/*
 * JSON writer implementation. See jsonw.h.
 */

#include <windows.h>
#include <string.h>
#include <wchar.h>
#include "jsonw.h"

#define SIE_JSON_INITIAL_CAPACITY 4096

typedef struct _SIE_JSON_ESCAPE
{
    const char *Text;
    size_t Length;
} SIE_JSON_ESCAPE;

static const SIE_JSON_ESCAPE SieJsonEscape[0x20] =
{
    { "\\u0000", 6 }, { "\\u0001", 6 }, { "\\u0002", 6 }, { "\\u0003", 6 },
    { "\\u0004", 6 }, { "\\u0005", 6 }, { "\\u0006", 6 }, { "\\u0007", 6 },
    { "\\b", 2 },     { "\\t", 2 },     { "\\n", 2 },     { "\\u000b", 6 },
    { "\\f", 2 },     { "\\r", 2 },     { "\\u000e", 6 }, { "\\u000f", 6 },
    { "\\u0010", 6 }, { "\\u0011", 6 }, { "\\u0012", 6 }, { "\\u0013", 6 },
    { "\\u0014", 6 }, { "\\u0015", 6 }, { "\\u0016", 6 }, { "\\u0017", 6 },
    { "\\u0018", 6 }, { "\\u0019", 6 }, { "\\u001a", 6 }, { "\\u001b", 6 },
    { "\\u001c", 6 }, { "\\u001d", 6 }, { "\\u001e", 6 }, { "\\u001f", 6 },
};

// Marks the writer as failed. Every later write becomes a no-op and SieJsonDetach returns NULL.
static void SieJsonFail(PSIE_JSON Json)
{
    Json->Failed = 1;
}

// Position to write Extra bytes at, growing the buffer when needed. NULL on allocation failure.
static char *SieJsonCursor(PSIE_JSON Json, size_t Extra)
{
    size_t needed = Json->Length + Extra + 1; // + NUL terminator
    size_t capacity;
    char *data;

    if (Json->Failed)
        return NULL;

    if (needed <= Json->Capacity)
        return Json->Data + Json->Length;

    capacity = Json->Capacity ? Json->Capacity : SIE_JSON_INITIAL_CAPACITY;

    while (capacity < needed)
        capacity *= 2;

    if (Json->Data)
        data = (char *)HeapReAlloc(GetProcessHeap(), 0, Json->Data, capacity);
    else
        data = (char *)HeapAlloc(GetProcessHeap(), 0, capacity);

    if (!data)
    {
        SieJsonFail(Json);
        return NULL;
    }

    Json->Data = data;
    Json->Capacity = capacity;

    return Json->Data + Json->Length;
}

static void SieJsonPutc(PSIE_JSON Json, char Char)
{
    char *cursor = SieJsonCursor(Json, 1);

    if (cursor)
    {
        *cursor = Char;
        Json->Length++;
    }
}

static void SieJsonPuts(PSIE_JSON Json, const char *Text, size_t Length)
{
    char *cursor = SieJsonCursor(Json, Length);

    if (cursor)
    {
        memcpy(cursor, Text, Length);
        Json->Length += Length;
    }
}

// Writes Value in decimal, returns the number of characters produced. Buffer needs 20 bytes.
static size_t SieJsonFormatU64(char *Buffer, uint64_t Value)
{
    char reversed[20];
    size_t count = 0;
    size_t i;

    do
    {
        reversed[count++] = (char)('0' + Value % 10);
        Value /= 10;
    } while (Value);

    for (i = 0; i < count; i++)
        Buffer[i] = reversed[count - i - 1];

    return count;
}

// Comma before a value, except before the first value in a container.
static void SieJsonSeparate(PSIE_JSON Json)
{
    if (Json->First[Json->Depth])
        Json->First[Json->Depth] = 0;
    else
        SieJsonPutc(Json, ',');
}

// Positions the writer for a value: "Key": inside an object, nothing more inside an array.
static void SieJsonStart(PSIE_JSON Json, const char *Key)
{
    SieJsonSeparate(Json);

    if (Key)
    {
        SieJsonPutc(Json, '"');
        SieJsonPuts(Json, Key, strlen(Key));
        SieJsonPuts(Json, "\":", 2);
    }
}

static void SieJsonBegin(PSIE_JSON Json, const char *Key, char Open)
{
    SieJsonStart(Json, Key);
    SieJsonPutc(Json, Open);

    if (Json->Depth + 1 >= SIE_JSON_MAX_DEPTH)
    {
        SieJsonFail(Json);
        return;
    }

    Json->Depth++;
    Json->First[Json->Depth] = 1;
    Json->IsArray[Json->Depth] = Open == '[';
}

static void SieJsonEncodePoint(PSIE_JSON Json, uint32_t CodePoint)
{
    char buffer[4];

    if (CodePoint < 0x80)
    {
        buffer[0] = (char)CodePoint;
        SieJsonPuts(Json, buffer, 1);
    }
    else if (CodePoint < 0x800)
    {
        buffer[0] = (char)(0xC0 | (CodePoint >> 6));
        buffer[1] = (char)(0x80 | (CodePoint & 0x3F));
        SieJsonPuts(Json, buffer, 2);
    }
    else if (CodePoint < 0x10000)
    {
        buffer[0] = (char)(0xE0 | (CodePoint >> 12));
        buffer[1] = (char)(0x80 | ((CodePoint >> 6) & 0x3F));
        buffer[2] = (char)(0x80 | (CodePoint & 0x3F));
        SieJsonPuts(Json, buffer, 3);
    }
    else
    {
        buffer[0] = (char)(0xF0 | (CodePoint >> 18));
        buffer[1] = (char)(0x80 | ((CodePoint >> 12) & 0x3F));
        buffer[2] = (char)(0x80 | ((CodePoint >> 6) & 0x3F));
        buffer[3] = (char)(0x80 | (CodePoint & 0x3F));
        SieJsonPuts(Json, buffer, 4);
    }
}

void SieJsonInit(PSIE_JSON Json)
{
    memset(Json, 0, sizeof(SIE_JSON));
    Json->First[0] = 1;
}

void SieJsonDestroy(PSIE_JSON Json)
{
    if (Json->Data)
        HeapFree(GetProcessHeap(), 0, Json->Data);

    SieJsonInit(Json);
}

char *SieJsonDetach(PSIE_JSON Json)
{
    char *data;

    if (!SieJsonCursor(Json, 0)) // allocates the buffer for an empty document, NULL on failure
        return NULL;

    Json->Data[Json->Length] = '\0';
    data = Json->Data;
    SieJsonInit(Json);

    return data;
}

void SieJsonObjectBegin(PSIE_JSON Json, const char *Key)
{
    SieJsonBegin(Json, Key, '{');
}

void SieJsonArrayBegin(PSIE_JSON Json, const char *Key)
{
    SieJsonBegin(Json, Key, '[');
}

void SieJsonEnd(PSIE_JSON Json)
{
    if (Json->Depth == 0)
    {
        SieJsonFail(Json);
        return;
    }

    SieJsonPutc(Json, Json->IsArray[Json->Depth] ? ']' : '}');
    Json->Depth--;
}

void SieJsonString(PSIE_JSON Json, const char *Key, const wchar_t *Text, size_t Length)
{
    size_t i;

    if (!Text)
    {
        SieJsonNull(Json, Key);
        return;
    }

    if (Length == (size_t)-1)
        Length = wcslen(Text);

    SieJsonStart(Json, Key);
    SieJsonPutc(Json, '"');

    for (i = 0; i < Length; i++)
    {
        uint32_t codeUnit = Text[i];
        uint32_t codePoint;

        if (codeUnit < 0x20)
        {
            SieJsonPuts(Json, SieJsonEscape[codeUnit].Text, SieJsonEscape[codeUnit].Length);
            continue;
        }

        if (codeUnit == '"' || codeUnit == '\\')
        {
            SieJsonPutc(Json, '\\');
            SieJsonPutc(Json, (char)codeUnit);
            continue;
        }

        // Surrogate pairs become one code point; an unpaired half becomes U+FFFD.
        if (codeUnit >= 0xD800 && codeUnit <= 0xDBFF)
        {
            if (i + 1 < Length && Text[i + 1] >= 0xDC00 && Text[i + 1] <= 0xDFFF)
            {
                codePoint = 0x10000 + ((codeUnit - 0xD800) << 10) + (Text[i + 1] - 0xDC00);
                i++;
            }
            else
            {
                codePoint = 0xFFFD;
            }
        }
        else if (codeUnit >= 0xDC00 && codeUnit <= 0xDFFF)
        {
            codePoint = 0xFFFD;
        }
        else
        {
            codePoint = codeUnit;
        }

        SieJsonEncodePoint(Json, codePoint);
    }

    SieJsonPutc(Json, '"');
}

void SieJsonLatin1(PSIE_JSON Json, const char *Key, const char *Text)
{
    size_t i;
    size_t length;

    if (!Text)
    {
        SieJsonNull(Json, Key);
        return;
    }

    length = strlen(Text);
    SieJsonStart(Json, Key);
    SieJsonPutc(Json, '"');

    // Text is already UTF-8; only JSON syntax characters need escaping.
    for (i = 0; i < length; i++)
    {
        char byte = Text[i];

        if ((unsigned char)byte < 0x20)
            SieJsonPuts(Json, SieJsonEscape[(unsigned char)byte].Text, SieJsonEscape[(unsigned char)byte].Length);
        else if (byte == '"' || byte == '\\')
        {
            SieJsonPutc(Json, '\\');
            SieJsonPutc(Json, byte);
        }
        else
            SieJsonPutc(Json, byte);
    }

    SieJsonPutc(Json, '"');
}

void SieJsonUint(PSIE_JSON Json, const char *Key, uint64_t Value)
{
    char buffer[20];

    SieJsonStart(Json, Key);
    SieJsonPuts(Json, buffer, SieJsonFormatU64(buffer, Value));
}

void SieJsonInt(PSIE_JSON Json, const char *Key, int64_t Value)
{
    char buffer[20];

    SieJsonStart(Json, Key);

    if (Value < 0)
    {
        SieJsonPutc(Json, '-');
        // Negating inside the cast avoids overflow at INT64_MIN.
        SieJsonPuts(Json, buffer, SieJsonFormatU64(buffer, (uint64_t)-(Value + 1) + 1));
    }
    else
    {
        SieJsonPuts(Json, buffer, SieJsonFormatU64(buffer, (uint64_t)Value));
    }
}

/*
 * Doubles are written with up to four decimal places, trailing zeros removed.
 * The engine only emits fractions (rates and ratios), so this is exact enough
 * and, unlike printf, independent of the process locale.
 */
void SieJsonDouble(PSIE_JSON Json, const char *Key, double Value)
{
    char buffer[20];
    char fraction[4];
    uint64_t integer;
    uint64_t decimals;
    size_t count;

    SieJsonStart(Json, Key);

    if (!(Value == Value) || Value > 1.0e15 || Value < -1.0e15) // NaN or out of range
    {
        SieJsonPuts(Json, "null", 4);
        return;
    }

    if (Value < 0)
    {
        SieJsonPutc(Json, '-');
        Value = -Value;
    }

    integer = (uint64_t)Value;
    decimals = (uint64_t)((Value - (double)integer) * 10000.0 + 0.5);

    if (decimals >= 10000) // rounding carried into the integer part
    {
        integer++;
        decimals = 0;
    }

    SieJsonPuts(Json, buffer, SieJsonFormatU64(buffer, integer));

    if (!decimals)
        return;

    for (count = 0; count < 4; count++)
    {
        fraction[3 - count] = (char)('0' + decimals % 10);
        decimals /= 10;
    }

    count = 4;

    while (count > 0 && fraction[count - 1] == '0')
        count--;

    SieJsonPutc(Json, '.');
    SieJsonPuts(Json, fraction, count);
}

void SieJsonBool(PSIE_JSON Json, const char *Key, int Flag)
{
    SieJsonStart(Json, Key);

    if (Flag == 0)
        SieJsonPuts(Json, "false", 5);
    else if (Flag == 1)
        SieJsonPuts(Json, "true", 4);
    else
        SieJsonPuts(Json, "null", 4);
}

void SieJsonNull(PSIE_JSON Json, const char *Key)
{
    SieJsonStart(Json, Key);
    SieJsonPuts(Json, "null", 4);
}

void SieJsonHex(PSIE_JSON Json, const char *Key, uint64_t Value)
{
    static const char digits[] = "0123456789abcdef";
    char buffer[20];
    size_t length = 3;
    int shift;

    SieJsonStart(Json, Key);
    buffer[0] = '"';
    buffer[1] = '0';
    buffer[2] = 'x';

    // Start at the most significant non-zero nibble (at least one digit).
    shift = 60;
    while (shift > 0 && !(Value >> shift))
        shift -= 4;

    for (; shift >= 0; shift -= 4)
        buffer[length++] = digits[(Value >> shift) & 0xF];

    buffer[length++] = '"';
    SieJsonPuts(Json, buffer, length);
}
