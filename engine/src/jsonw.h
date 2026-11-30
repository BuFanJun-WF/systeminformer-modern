/*
 * Minimal JSON writer: builds a UTF-8 document in a growable buffer.
 *
 * The engine's output is consumed by the Tauri shell, which forwards it to the
 * web UI unchanged, so the writer favours speed and a small API over a full
 * object model. Values are written as they are produced; there is no tree.
 *
 * Usage:
 *   SIE_JSON json;
 *   SieJsonInit(&json);
 *   SieJsonObjectBegin(&json, NULL);            root
 *   SieJsonUint(&json, "pid", 1234);            object member
 *   SieJsonArrayBegin(&json, "processes");      nested container
 *   SieJsonObjectBegin(&json, NULL);            array element
 *   ...
 *   SieJsonEnd(&json);                          x3
 *   char *document = SieJsonDetach(&json);
 */

#ifndef SI_ENGINE_JSONW_H
#define SI_ENGINE_JSONW_H

#include <stddef.h>
#include <stdint.h>

#define SIE_JSON_MAX_DEPTH 64

typedef struct _SIE_JSON
{
    char *Data;
    size_t Length;
    size_t Capacity;
    /* Per nesting level: non-zero while no element has been written yet. */
    unsigned char First[SIE_JSON_MAX_DEPTH];
    /* Per nesting level: non-zero for arrays, zero for objects. */
    unsigned char IsArray[SIE_JSON_MAX_DEPTH];
    int Depth;
    unsigned char Failed;
} SIE_JSON, *PSIE_JSON;

void SieJsonInit(PSIE_JSON Json);
void SieJsonDestroy(PSIE_JSON Json);
/* Hands the document back (NUL-terminated) and resets the writer. NULL when an allocation failed. */
char *SieJsonDetach(PSIE_JSON Json);

/*
 * Key is the member name inside an object, or NULL when the value is an array
 * element (or the root). String lengths are UTF-16 code units; Length may be
 * (size_t)-1 for NUL-terminated input.
 */
void SieJsonObjectBegin(PSIE_JSON Json, const char *Key);
void SieJsonArrayBegin(PSIE_JSON Json, const char *Key);
void SieJsonEnd(PSIE_JSON Json);
void SieJsonString(PSIE_JSON Json, const char *Key, const wchar_t *Text, size_t Length);
void SieJsonLatin1(PSIE_JSON Json, const char *Key, const char *Text);
void SieJsonUint(PSIE_JSON Json, const char *Key, uint64_t Value);
void SieJsonInt(PSIE_JSON Json, const char *Key, int64_t Value);
void SieJsonDouble(PSIE_JSON Json, const char *Key, double Value);
/* Flag: 1 -> true, 0 -> false, anything else -> null. */
void SieJsonBool(PSIE_JSON Json, const char *Key, int Flag);
void SieJsonNull(PSIE_JSON Json, const char *Key);
/* Unsigned value formatted as a 0x-prefixed hexadecimal string. */
void SieJsonHex(PSIE_JSON Json, const char *Key, uint64_t Value);

#endif
