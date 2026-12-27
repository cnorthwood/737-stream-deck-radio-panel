/** Made up for the tests. It copies the header's syntax, not its contents. */
export const FAKE_HEADER = `
#define PMDG_NG3_DATA_NAME			"Fake_Data"
#define PMDG_NG3_DATA_ID			0x10
#define PMDG_NG3_DATA_DEFINITION	0x11
#define PMDG_NG3_CONTROL_NAME		"Fake_Control"
#define PMDG_NG3_CONTROL_ID			0x12
#define PMDG_NG3_CONTROL_DEFINITION	0x13

struct PMDG_NG3_Data
{
	bool			FirstFlag;			// a comment; with a semicolon
	unsigned int	Counters[3];
	bool			Pair[2], Single;
	unsigned char	XPDR_ModeSel;		/* block comment */
	unsigned short	AircraftModel;
	char			Name[9];
	short			Signed;
};

#define MOUSE_FLAG_LEFTSINGLE    0x20000000
#define MOUSE_FLAG_LEFTRELEASE   0x00020000
#define MOUSE_FLAG_WHEEL_UP      0x00004000
#define MOUSE_FLAG_WHEEL_DOWN    0x00002000   // trailing comment

#define THIRD_PARTY_EVENT_ID_MIN		0x00011000		// equals to 69632
#define EVT_TCAS_MODE		(THIRD_PARTY_EVENT_ID_MIN + 5)
#define EVT_TCAS_IDENT		(THIRD_PARTY_EVENT_ID_MIN + 6)
`
