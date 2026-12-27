import {
  ClientDataPeriod,
  ClientDataRequestFlag,
  type ConnectionOptions,
  DataRequestFlag,
  EventFlag,
  open,
  Protocol,
  SimConnectConstants,
  SimConnectDataType,
  SimConnectPeriod,
} from 'node-simconnect'
import { type PmdgHeader, readIntegerField } from './pmdgHeader.ts'
import { SIM_VARIABLES, type SimLink, type SimVariable } from './simLink.ts'

const HIGHEST_PRIORITY = 1
const CONTROL_AREA_SIZE = 8
const REMEMBERED_PACKETS = 500
const AIRCRAFT_PATH_REQUEST_ID = 100
const PMDG_DATA_REQUEST_ID = 200
const PMDG_DATA_ONCE_REQUEST_ID = 201
const PMDG_CONTROL_REQUEST_ID = 202

export interface SimConnectLinkOptions {
  header: PmdgHeader
  applicationName: string
  /** Called whenever any value arrives. */
  onUpdate?: () => void
  onProblem: (message: string) => void
  onDisconnect: () => void
  connection?: ConnectionOptions
}

export async function connectToSim({
  header,
  applicationName,
  onUpdate = () => {},
  onProblem,
  onDisconnect,
  connection,
}: SimConnectLinkOptions): Promise<SimLink> {
  const { handle } = await open(applicationName, Protocol.SunRise, connection)

  const simValues = new Map<SimVariable, number>()
  const clientEventIds = new Map<string, number>()
  const sentPackets = new Map<number, string>()
  let aircraftPath: string | undefined
  let pmdgBytes: Buffer | undefined
  let isPmdgSubscriptionWorking = false
  let controlAreaEvent = 0
  let isClosed = false

  // SimConnect reports a bad request later, identified only by the ID of the packet that caused it.
  const track = (description: string, sendId: number) => {
    sentPackets.set(sendId, description)
    // Rejections arrive promptly, so old entries are only a slow leak over a long flight.
    if (sentPackets.size > REMEMBERED_PACKETS) sentPackets.delete(sentPackets.keys().next().value!)
  }

  handle.on('exception', ({ exceptionName, exception, sendId }) => {
    onProblem(`SimConnect rejected ${sentPackets.get(sendId) ?? `packet ${sendId}`}: ${exceptionName ?? exception}`)
  })
  const disconnected = () => {
    if (isClosed) return
    isClosed = true
    handle.close()
    onDisconnect()
  }
  // "quit" is the sim shutting down normally. "close" also covers a crash.
  handle.on('quit', disconnected)
  handle.on('close', disconnected)
  handle.on('error', (error) => onProblem(`Connection error: ${error.message}`))

  const variables = Object.keys(SIM_VARIABLES) as SimVariable[]

  handle.on('simObjectData', ({ requestID, data }) => {
    const variable = variables[requestID]
    if (variable !== undefined) simValues.set(variable, data.readFloat64())
    onUpdate()
  })

  handle.on('systemState', ({ requestID, dataString }) => {
    if (requestID === AIRCRAFT_PATH_REQUEST_ID) aircraftPath = dataString
    onUpdate()
  })

  handle.on('clientData', ({ requestID, data }) => {
    if (requestID === PMDG_CONTROL_REQUEST_ID) {
      controlAreaEvent = data.readUint32()
    } else if (requestID === PMDG_DATA_REQUEST_ID || requestID === PMDG_DATA_ONCE_REQUEST_ID) {
      pmdgBytes = Buffer.from(data.readBytes(header.data.layout.size))
      if (requestID === PMDG_DATA_REQUEST_ID) isPmdgSubscriptionWorking = true
    }
    onUpdate()
  })

  // One definition per variable, so a rejected name cannot shift the values of the others.
  variables.forEach((variable, index) => {
    const { name, unit } = SIM_VARIABLES[variable]
    track(`variable "${name}"`, handle.addToDataDefinition(index, name, unit, SimConnectDataType.FLOAT64))
    track(
      `request for "${name}"`,
      handle.requestDataOnSimObject(
        index,
        index,
        SimConnectConstants.OBJECT_ID_USER,
        // Visual frames keep coming while the sim is paused. Sim frames do not.
        SimConnectPeriod.VISUAL_FRAME,
        DataRequestFlag.DATA_REQUEST_FLAG_CHANGED,
      ),
    )
  })
  const refreshAircraftPath = () => {
    track('request for the loaded aircraft', handle.requestSystemState(AIRCRAFT_PATH_REQUEST_ID, 'AircraftLoaded'))
  }
  refreshAircraftPath()

  const requestClientData = (area: PmdgHeader['data'] | PmdgHeader['control'], requestId: number, period: ClientDataPeriod) =>
    track(
      `request for ${area.name}`,
      handle.requestClientData(
        area.id,
        requestId,
        area.definitionId,
        period,
        period === ClientDataPeriod.ONCE
          ? ClientDataRequestFlag.CLIENT_DATA_REQUEST_FLAG_DEFAULT
          : ClientDataRequestFlag.CLIENT_DATA_REQUEST_FLAG_CHANGED,
      ),
    )

  track(`mapping of ${header.data.name}`, handle.mapClientDataNameToID(header.data.name, header.data.id))
  track(
    `definition of ${header.data.name}`,
    handle.addToClientDataDefinition(header.data.definitionId, 0, header.data.layout.size),
  )
  requestClientData(header.data, PMDG_DATA_REQUEST_ID, ClientDataPeriod.ON_SET)
  requestClientData(header.data, PMDG_DATA_ONCE_REQUEST_ID, ClientDataPeriod.ONCE)

  track(`mapping of ${header.control.name}`, handle.mapClientDataNameToID(header.control.name, header.control.id))
  track(
    `definition of ${header.control.name}`,
    handle.addToClientDataDefinition(header.control.definitionId, 0, CONTROL_AREA_SIZE),
  )
  requestClientData(header.control, PMDG_CONTROL_REQUEST_ID, ClientDataPeriod.ON_SET)

  return {
    header,
    read: (variable) => simValues.get(variable),
    aircraftPath: () => aircraftPath,
    refreshAircraftPath,
    readPmdg: (fieldName) =>
      pmdgBytes === undefined ? undefined : readIntegerField(header.data.layout, pmdgBytes, fieldName),
    refreshPmdg: () => {
      // PMDG creates its data area when the 737 loads, which can be long after we first subscribed.
      if (!isPmdgSubscriptionWorking) requestClientData(header.data, PMDG_DATA_REQUEST_ID, ClientDataPeriod.ON_SET)
      requestClientData(header.data, PMDG_DATA_ONCE_REQUEST_ID, ClientDataPeriod.ONCE)
    },
    sendEvent: (eventName, parameter = 0) => {
      let clientEventId = clientEventIds.get(eventName)
      if (clientEventId === undefined) {
        clientEventId = clientEventIds.size
        clientEventIds.set(eventName, clientEventId)
        track(`event name "${eventName}"`, handle.mapClientEventToSimEvent(clientEventId, eventName))
      }
      track(
        `event ${eventName} (${parameter})`,
        handle.transmitClientEvent(
          SimConnectConstants.OBJECT_ID_USER,
          clientEventId,
          parameter,
          HIGHEST_PRIORITY,
          EventFlag.EVENT_FLAG_GROUPID_IS_PRIORITY,
        ),
      )
    },
    isControlAreaFree: () => controlAreaEvent === 0,
    writeControlArea: (eventId, parameter) => {
      const command = Buffer.alloc(CONTROL_AREA_SIZE)
      command.writeUInt32LE(eventId, 0)
      command.writeUInt32LE(parameter, 4)
      controlAreaEvent = eventId
      track(
        `control area command ${eventId} (${parameter})`,
        handle.setClientData(header.control.id, header.control.definitionId, 0, 0, CONTROL_AREA_SIZE, command),
      )
    },
    close: () => {
      isClosed = true
      handle.close()
    },
  }
}
