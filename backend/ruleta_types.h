#ifndef RULETA_TYPES_H
#define RULETA_TYPES_H

#include <stdint.h>
#include <stddef.h>

typedef uint8_t  u8;
typedef uint16_t u16;
typedef uint32_t u32;
typedef uint64_t u64;

typedef int8_t   s8;
typedef int16_t  s16;
typedef int32_t  s32;
typedef int64_t  s64;

typedef float    f32;
typedef double   f64;

typedef int32_t  b32;
typedef size_t   umm;

#define global_variable static
#define internal_function static
#define kilobytes(value) ((value) * 1024LL)
#define megabytes(value) (kilobytes(value) * 1024LL)
#define array_count(array) (sizeof(array) / sizeof((array)[0]))

#define zero_struct(instance) zero_memory(&(instance), sizeof(instance))
#define zero_array(count, pointer) zero_memory((pointer), (count) * sizeof((pointer)[0]))

//
//  @NOTE: Basic memory helpers without CRT dependencies
//
internal_function void
zero_memory(void *destination, umm byte_count) {
    u8 *byte_pointer = (u8 *) destination;
    for (umm index = 0; index < byte_count; ++index) {
        byte_pointer[index] = 0;
    }
}

internal_function void
copy(const void *source, void *destination, umm byte_count) {
    const u8 *source_bytes = (const u8 *) source;
    u8 *destination_bytes = (u8 *) destination;
    for (umm index = 0; index < byte_count; ++index) {
        destination_bytes[index] = source_bytes[index];
    }
}

internal_function umm
chararray_length(const char *text) {
    if (!text) {
        return(0);
    }
    umm length = 0;
    while (text[length] != '\0') {
        ++length;
    }
    return(length);
}

internal_function b32
strings_equal(const char *first, const char *second) {
    if (!first || !second) {
        return(0);
    }
    umm index = 0;
    while (first[index] != '\0' && second[index] != '\0') {
        if (first[index] != second[index]) {
            return(0);
        }
        ++index;
    }
    return(first[index] == '\0' && second[index] == '\0');
}

internal_function b32
string_starts_with(const char *text, const char *prefix) {
    if (!text || !prefix) {
        return(0);
    }
    umm index = 0;
    while (prefix[index] != '\0') {
        if (text[index] != prefix[index]) {
            return(0);
        }
        ++index;
    }
    return(1);
}

internal_function b32
strings_equal_length(const char *first, umm first_length, const char *second) {
    umm second_length = chararray_length(second);
    if (first_length != second_length) {
        return(0);
    }
    for (umm index = 0; index < first_length; ++index) {
        if (first[index] != second[index]) {
            return(0);
        }
    }
    return(1);
}

internal_function void
copy_c_string(const char *source, char *destination, umm destination_capacity) {
    if (!destination || destination_capacity == 0) {
        return;
    }
    if (!source) {
        destination[0] = '\0';
        return;
    }
    umm index = 0;
    while (source[index] != '\0' && index + 1 < destination_capacity) {
        destination[index] = source[index];
        ++index;
    }
    destination[index] = '\0';
}

internal_function char
to_lower_ascii(char character) {
    if (character >= 'A' && character <= 'Z') {
        return((char) (character + ('a' - 'A')));
    }
    return(character);
}

internal_function b32
strings_equal_case_insensitive_length(const char *first, umm first_length, const char *second) {
    umm second_length = chararray_length(second);
    if (first_length != second_length) {
        return(0);
    }
    for (umm index = 0; index < first_length; ++index) {
        if (to_lower_ascii(first[index]) != to_lower_ascii(second[index])) {
            return(0);
        }
    }
    return(1);
}

//
//  @NOTE: Fixed arena allocator (Pocketaxy / Mapmaker style)
//
struct memory_arena {
    u8 *base;
    umm size;
    umm used;
};

internal_function void
initialize_arena(memory_arena *arena, void *base, umm size) {
    arena->base = (u8 *) base;
    arena->size = size;
    arena->used = 0;
}

internal_function void *
push_size(memory_arena *arena, umm byte_count) {
    umm aligned = (byte_count + 7) & ~((umm) 7);
    if (arena->used + aligned > arena->size) {
        return(0);
    }
    void *result = arena->base + arena->used;
    arena->used += aligned;
    zero_memory(result, aligned);
    return(result);
}

#define push_struct(arena, type) (type *) push_size((arena), sizeof(type))
#define push_array(arena, count, type) (type *) push_size((arena), (count) * sizeof(type))

//
//  @NOTE: Growable-free buffer writer for HTTP and JSON output
//
struct string_buffer {
    char *data;
    umm capacity;
    umm used;
};

internal_function void
buffer_reset(string_buffer *buffer) {
    buffer->used = 0;
    if (buffer->data && buffer->capacity > 0) {
        buffer->data[0] = '\0';
    }
}

internal_function void
buffer_append_char(string_buffer *buffer, char character) {
    if (buffer->used + 1 < buffer->capacity) {
        buffer->data[buffer->used] = character;
        ++buffer->used;
        buffer->data[buffer->used] = '\0';
    }
}

internal_function void
buffer_append_bytes(string_buffer *buffer, const char *text, umm byte_count) {
    for (umm index = 0; index < byte_count; ++index) {
        if (buffer->used + 1 >= buffer->capacity) {
            break;
        }
        buffer->data[buffer->used] = text[index];
        ++buffer->used;
    }
    if (buffer->capacity > 0) {
        buffer->data[buffer->used] = '\0';
    }
}

internal_function void
buffer_append_string(string_buffer *buffer, const char *text) {
    if (!text) {
        return;
    }
    buffer_append_bytes(buffer, text, chararray_length(text));
}

internal_function void
buffer_append_u64(string_buffer *buffer, u64 value) {
    char digits[32];
    umm digit_count = 0;
    if (value == 0) {
        buffer_append_char(buffer, '0');
        return;
    }
    while (value > 0 && digit_count < sizeof(digits)) {
        digits[digit_count] = (char) ('0' + (value % 10));
        ++digit_count;
        value /= 10;
    }
    while (digit_count > 0) {
        --digit_count;
        buffer_append_char(buffer, digits[digit_count]);
    }
}

internal_function void
buffer_append_s64(string_buffer *buffer, s64 value) {
    if (value < 0) {
        buffer_append_char(buffer, '-');
        u64 magnitude = (u64) (-(value + 1)) + 1;
        buffer_append_u64(buffer, magnitude);
    } else {
        buffer_append_u64(buffer, (u64) value);
    }
}

internal_function void
buffer_append_json_string(string_buffer *buffer, const char *text) {
    buffer_append_char(buffer, '"');
    if (text) {
        for (umm index = 0; text[index] != '\0'; ++index) {
            u8 character = (u8) text[index];
            if (character == '"') {
                buffer_append_string(buffer, "\\\"");
            } else if (character == '\\') {
                buffer_append_string(buffer, "\\\\");
            } else if (character == '\n') {
                buffer_append_string(buffer, "\\n");
            } else if (character == '\r') {
                buffer_append_string(buffer, "\\r");
            } else if (character == '\t') {
                buffer_append_string(buffer, "\\t");
            } else if (character < 0x20) {
                buffer_append_char(buffer, ' ');
            } else {
                buffer_append_char(buffer, (char) character);
            }
        }
    }
    buffer_append_char(buffer, '"');
}

#endif
