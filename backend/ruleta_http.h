#ifndef RULETA_HTTP_H
#define RULETA_HTTP_H

#include "ruleta_types.h"

#define MAX_REQUEST_SIZE   (64 * 1024)
#define MAX_RESPONSE_SIZE  (512 * 1024)

struct http_request {
    char method[16];
    char path[256];
    char query[512];
    char admin_key[128];
    const char *body;
    umm body_length;
};

internal_function b32
extract_query_param(const char *query, const char *key, char *destination, umm destination_capacity) {
    if (!query || !key || !destination || destination_capacity == 0) {
        return(0);
    }
    umm key_length = chararray_length(key);
    const char *cursor = query;
    while (*cursor != '\0') {
        const char *pair_start = cursor;
        const char *equals_pos = 0;
        while (*cursor != '\0' && *cursor != '&') {
            if (*cursor == '=' && !equals_pos) {
                equals_pos = cursor;
            }
            ++cursor;
        }
        if (equals_pos && (umm) (equals_pos - pair_start) == key_length) {
            if (strings_equal_length(pair_start, key_length, key)) {
                const char *value_start = equals_pos + 1;
                umm value_length = (umm) (cursor - value_start);
                umm written = 0;
                for (umm index = 0; index < value_length && written + 1 < destination_capacity; ++index) {
                    char character = value_start[index];
                    if (character == '+') {
                        destination[written] = ' ';
                    } else if (character == '%' && index + 2 < value_length) {
                        u8 high = 0;
                        u8 low = 0;
                        char h = to_lower_ascii(value_start[index + 1]);
                        char l = to_lower_ascii(value_start[index + 2]);
                        if (h >= '0' && h <= '9') { high = (u8) (h - '0'); }
                        else if (h >= 'a' && h <= 'f') { high = (u8) (10 + h - 'a'); }
                        if (l >= '0' && l <= '9') { low = (u8) (l - '0'); }
                        else if (l >= 'a' && l <= 'f') { low = (u8) (10 + l - 'a'); }
                        destination[written] = (char) ((high << 4) | low);
                        index += 2;
                    } else {
                        destination[written] = character;
                    }
                    ++written;
                }
                destination[written] = '\0';
                return(1);
            }
        }
        if (*cursor == '&') {
            ++cursor;
        }
    }
    destination[0] = '\0';
    return(0);
}

internal_function b32
parse_http_request(const char *raw_request, umm raw_length, http_request *request) {
    zero_struct(*request);
    umm header_end = 0;
    b32 found_header_end = 0;
    for (umm index = 0; index + 3 < raw_length; ++index) {
        if (raw_request[index] == '\r' && raw_request[index + 1] == '\n' &&
            raw_request[index + 2] == '\r' && raw_request[index + 3] == '\n') {
            header_end = index + 4;
            found_header_end = 1;
            break;
        }
    }
    if (!found_header_end) {
        return(0);
    }

    umm line_end = 0;
    while (line_end < header_end && raw_request[line_end] != '\r' && raw_request[line_end] != '\n') {
        ++line_end;
    }

    umm cursor = 0;
    umm method_index = 0;
    while (cursor < line_end && raw_request[cursor] != ' ' && method_index + 1 < sizeof(request->method)) {
        request->method[method_index] = raw_request[cursor];
        ++method_index;
        ++cursor;
    }
    request->method[method_index] = '\0';

    while (cursor < line_end && raw_request[cursor] == ' ') {
        ++cursor;
    }

    umm path_index = 0;
    b32 in_query = 0;
    umm query_index = 0;
    while (cursor < line_end && raw_request[cursor] != ' ') {
        if (raw_request[cursor] == '?' && !in_query) {
            in_query = 1;
            ++cursor;
            continue;
        }
        if (!in_query) {
            if (path_index + 1 < sizeof(request->path)) {
                request->path[path_index] = raw_request[cursor];
                ++path_index;
            }
        } else {
            if (query_index + 1 < sizeof(request->query)) {
                request->query[query_index] = raw_request[cursor];
                ++query_index;
            }
        }
        ++cursor;
    }
    request->path[path_index] = '\0';
    request->query[query_index] = '\0';

    cursor = line_end;
    while (cursor < header_end) {
        while (cursor < header_end && (raw_request[cursor] == '\r' || raw_request[cursor] == '\n')) {
            ++cursor;
        }
        if (cursor >= header_end) {
            break;
        }
        umm current_line_start = cursor;
        while (cursor < header_end && raw_request[cursor] != '\r' && raw_request[cursor] != '\n') {
            ++cursor;
        }
        umm current_line_end = cursor;
        umm colon_pos = current_line_start;
        while (colon_pos < current_line_end && raw_request[colon_pos] != ':') {
            ++colon_pos;
        }
        if (colon_pos < current_line_end) {
            const char *header_name = raw_request + current_line_start;
            umm header_name_length = colon_pos - current_line_start;
            if (strings_equal_case_insensitive_length(header_name, header_name_length, "X-Admin-Key")) {
                umm value_start = colon_pos + 1;
                while (value_start < current_line_end && raw_request[value_start] == ' ') {
                    ++value_start;
                }
                umm out_index = 0;
                for (umm index = value_start; index < current_line_end && out_index + 1 < sizeof(request->admin_key); ++index) {
                    request->admin_key[out_index] = raw_request[index];
                    ++out_index;
                }
                request->admin_key[out_index] = '\0';
            }
        }
    }

    request->body = raw_request + header_end;
    request->body_length = raw_length - header_end;
    return(1);
}

//
//  @NOTE: Minimal JSON scanners (zero std / zero heap)
//
internal_function void
json_skip_whitespace(const char **cursor, const char *end) {
    while (*cursor < end) {
        char c = **cursor;
        if (c == ' ' || c == '\t' || c == '\r' || c == '\n') {
            ++(*cursor);
        } else {
            break;
        }
    }
}

internal_function b32
json_parse_string(const char **cursor, const char *end, char *destination, umm destination_capacity) {
    json_skip_whitespace(cursor, end);
    if (*cursor >= end || **cursor != '"') {
        return(0);
    }
    ++(*cursor);
    umm written = 0;
    while (*cursor < end && **cursor != '"') {
        char character = **cursor;
        ++(*cursor);
        if (character == '\\' && *cursor < end) {
            char escaped = **cursor;
            ++(*cursor);
            if (escaped == 'n') { character = '\n'; }
            else if (escaped == 'r') { character = '\r'; }
            else if (escaped == 't') { character = '\t'; }
            else { character = escaped; }
        }
        if (written + 1 < destination_capacity) {
            destination[written] = character;
            ++written;
        }
    }
    if (*cursor < end && **cursor == '"') {
        ++(*cursor);
    }
    if (destination_capacity > 0) {
        destination[written] = '\0';
    }
    return(1);
}

internal_function b32
json_parse_s64(const char **cursor, const char *end, s64 *output) {
    json_skip_whitespace(cursor, end);
    b32 negative = 0;
    if (*cursor < end && **cursor == '-') {
        negative = 1;
        ++(*cursor);
    }
    if (*cursor >= end || **cursor < '0' || **cursor > '9') {
        return(0);
    }
    s64 result = 0;
    while (*cursor < end && **cursor >= '0' && **cursor <= '9') {
        result = result * 10 + (s64) (**cursor - '0');
        ++(*cursor);
    }
    *output = negative ? -result : result;
    return(1);
}

internal_function b32
json_find_key_value(const char *object_start, const char *object_end, const char *key, const char **value_out) {
    const char *cursor = object_start;
    char parsed_key[64];
    while (cursor < object_end) {
        json_skip_whitespace(&cursor, object_end);
        if (cursor >= object_end || *cursor == '}') {
            break;
        }
        if (*cursor == '{' || *cursor == ',') {
            ++cursor;
            continue;
        }
        if (*cursor == '"') {
            if (!json_parse_string(&cursor, object_end, parsed_key, sizeof(parsed_key))) {
                return(0);
            }
            json_skip_whitespace(&cursor, object_end);
            if (cursor < object_end && *cursor == ':') {
                ++cursor;
                json_skip_whitespace(&cursor, object_end);
                if (strings_equal(parsed_key, key)) {
                    *value_out = cursor;
                    return(1);
                }
                if (cursor < object_end && *cursor == '"') {
                    char skip_buffer[256];
                    json_parse_string(&cursor, object_end, skip_buffer, sizeof(skip_buffer));
                } else if (cursor < object_end && (*cursor == '{' || *cursor == '[')) {
                    char open_char = *cursor;
                    char close_char = (open_char == '{') ? '}' : ']';
                    s32 depth = 0;
                    while (cursor < object_end) {
                        if (*cursor == '"') {
                            char skip_buffer[128];
                            json_parse_string(&cursor, object_end, skip_buffer, sizeof(skip_buffer));
                            continue;
                        }
                        if (*cursor == open_char) { ++depth; }
                        else if (*cursor == close_char) {
                            --depth;
                            if (depth == 0) {
                                ++cursor;
                                break;
                            }
                        }
                        ++cursor;
                    }
                } else {
                    while (cursor < object_end && *cursor != ',' && *cursor != '}') {
                        ++cursor;
                    }
                }
            }
        } else {
            ++cursor;
        }
    }
    return(0);
}

internal_function b32
json_get_string(const char *object_start, const char *object_end, const char *key, char *destination, umm capacity) {
    const char *value = 0;
    if (!json_find_key_value(object_start, object_end, key, &value)) {
        return(0);
    }
    return(json_parse_string(&value, object_end, destination, capacity));
}

internal_function b32
json_get_s64(const char *object_start, const char *object_end, const char *key, s64 *output) {
    const char *value = 0;
    if (!json_find_key_value(object_start, object_end, key, &value)) {
        return(0);
    }
    return(json_parse_s64(&value, object_end, output));
}

#endif
