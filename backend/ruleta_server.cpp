#include "ruleta_types.h"
#include "ruleta_state.h"
#include "ruleta_http.h"

#include <arpa/inet.h>
#include <errno.h>
#include <netinet/in.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/mman.h>
#include <sys/socket.h>
#include <unistd.h>

#define DEFAULT_PORT       8080
#define DEFAULT_ADMIN_KEY  "navidad2026"
#define STATE_FILE_PATH    "ruleta_state.bin"
#define STATE_TEMP_PATH    "ruleta_state.bin.tmp"

global_variable volatile sig_atomic_t global_running = 1;

internal_function void
handle_shutdown_signal(s32 signal_number) {
    if (signal_number == SIGINT || signal_number == SIGTERM) {
        global_running = 0;
    }
}

//
//  @NOTE: Environment parsing helpers without std::string
//
internal_function u16
parse_port_env(void) {
    const char *port_text = getenv("RULETA_PORT");
    if (!port_text || port_text[0] == '\0') {
        return((u16) DEFAULT_PORT);
    }
    u32 parsed = 0;
    for (umm index = 0; port_text[index] != '\0'; ++index) {
        char character = port_text[index];
        if (character < '0' || character > '9') {
            return((u16) DEFAULT_PORT);
        }
        parsed = parsed * 10u + (u32) (character - '0');
    }
    if (parsed == 0 || parsed > 65535u) {
        return((u16) DEFAULT_PORT);
    }
    return((u16) parsed);
}

internal_function const char *
get_admin_key_env(void) {
    const char *key = getenv("RULETA_ADMIN_KEY");
    if (!key || key[0] == '\0') {
        return(DEFAULT_ADMIN_KEY);
    }
    return(key);
}

//
//  @NOTE: HTTP response helpers with CORS enabled for GitHub Pages frontend
//
internal_function void
send_all_socket_bytes(s32 client_socket, const char *data, umm byte_count) {
    umm total_sent = 0;
    while (total_sent < byte_count) {
        ssize_t result = write(client_socket, data + total_sent, byte_count - total_sent);
        if (result <= 0) {
            break;
        }
        total_sent += (umm) result;
    }
}

internal_function void
send_http_json_response(s32 client_socket, s32 status_code, const char *status_text, const char *json_body, umm json_length, string_buffer *header_buffer) {
    buffer_reset(header_buffer);
    buffer_append_string(header_buffer, "HTTP/1.1 ");
    buffer_append_s64(header_buffer, (s64) status_code);
    buffer_append_char(header_buffer, ' ');
    buffer_append_string(header_buffer, status_text);
    buffer_append_string(header_buffer, "\r\nContent-Type: application/json; charset=utf-8\r\n");
    buffer_append_string(header_buffer, "Access-Control-Allow-Origin: *\r\n");
    buffer_append_string(header_buffer, "Access-Control-Allow-Methods: GET, POST, DELETE, OPTIONS\r\n");
    buffer_append_string(header_buffer, "Access-Control-Allow-Headers: Content-Type, X-Admin-Key\r\n");
    buffer_append_string(header_buffer, "Cache-Control: no-store\r\n");
    buffer_append_string(header_buffer, "Content-Length: ");
    buffer_append_u64(header_buffer, (u64) json_length);
    buffer_append_string(header_buffer, "\r\nConnection: close\r\n\r\n");

    send_all_socket_bytes(client_socket, header_buffer->data, header_buffer->used);
    if (json_body && json_length > 0) {
        send_all_socket_bytes(client_socket, json_body, json_length);
    }
}

internal_function void
send_cors_preflight(s32 client_socket, string_buffer *header_buffer) {
    buffer_reset(header_buffer);
    buffer_append_string(header_buffer, "HTTP/1.1 204 No Content\r\n");
    buffer_append_string(header_buffer, "Access-Control-Allow-Origin: *\r\n");
    buffer_append_string(header_buffer, "Access-Control-Allow-Methods: GET, POST, DELETE, OPTIONS\r\n");
    buffer_append_string(header_buffer, "Access-Control-Allow-Headers: Content-Type, X-Admin-Key\r\n");
    buffer_append_string(header_buffer, "Access-Control-Max-Age: 86400\r\n");
    buffer_append_string(header_buffer, "Content-Length: 0\r\n");
    buffer_append_string(header_buffer, "Connection: close\r\n\r\n");
    send_all_socket_bytes(client_socket, header_buffer->data, header_buffer->used);
}

internal_function void
send_json_error(s32 client_socket, s32 status_code, const char *status_text, const char *error_message, string_buffer *body_buffer, string_buffer *header_buffer) {
    buffer_reset(body_buffer);
    buffer_append_string(body_buffer, "{\"ok\":false,\"error\":");
    buffer_append_json_string(body_buffer, error_message);
    buffer_append_char(body_buffer, '}');
    send_http_json_response(client_socket, status_code, status_text, body_buffer->data, body_buffer->used, header_buffer);
}

//
//  @NOTE: JSON serializers for public and admin state views
//
internal_function void
append_public_prizes_json(string_buffer *output, const ruleta_state *state) {
    buffer_append_char(output, '[');
    for (u32 index = 0; index < state->prize_count; ++index) {
        const prize_entry *prize = &state->prizes[index];
        if (index > 0) {
            buffer_append_char(output, ',');
        }
        buffer_append_string(output, "{\"id\":");
        buffer_append_u64(output, (u64) prize->id);
        buffer_append_string(output, ",\"name\":");
        buffer_append_json_string(output, prize->name);
        buffer_append_string(output, ",\"color\":");
        buffer_append_json_string(output, prize->color);
        buffer_append_string(output, ",\"available\":");
        buffer_append_string(output, (prize->stock > 0 && prize->weight > 0) ? "true" : "false");
        buffer_append_char(output, '}');
    }
    buffer_append_char(output, ']');
}

internal_function void
append_admin_state_json(string_buffer *output, const ruleta_state *state) {
    buffer_append_string(output, "{\"ok\":true,\"prizes\":[");
    for (u32 index = 0; index < state->prize_count; ++index) {
        const prize_entry *prize = &state->prizes[index];
        if (index > 0) {
            buffer_append_char(output, ',');
        }
        buffer_append_string(output, "{\"id\":");
        buffer_append_u64(output, (u64) prize->id);
        buffer_append_string(output, ",\"name\":");
        buffer_append_json_string(output, prize->name);
        buffer_append_string(output, ",\"color\":");
        buffer_append_json_string(output, prize->color);
        buffer_append_string(output, ",\"weight\":");
        buffer_append_u64(output, (u64) prize->weight);
        buffer_append_string(output, ",\"stock\":");
        buffer_append_s64(output, (s64) prize->stock);
        buffer_append_string(output, ",\"won_count\":");
        buffer_append_u64(output, (u64) prize->won_count);
        buffer_append_char(output, '}');
    }

    buffer_append_string(output, "],\"coupons\":[");
    b32 first_coupon = 1;
    for (u32 index = state->coupon_count; index > 0; --index) {
        const coupon_entry *coupon = &state->coupons[index - 1];
        if (!coupon->active) {
            continue;
        }
        if (!first_coupon) {
            buffer_append_char(output, ',');
        }
        first_coupon = 0;
        buffer_append_string(output, "{\"token\":");
        buffer_append_json_string(output, coupon->token);
        buffer_append_string(output, ",\"note\":");
        buffer_append_json_string(output, coupon->note);
        buffer_append_string(output, ",\"used\":");
        buffer_append_string(output, coupon->used ? "true" : "false");
        buffer_append_string(output, ",\"created_at\":");
        buffer_append_u64(output, coupon->created_at);
        buffer_append_string(output, ",\"used_at\":");
        buffer_append_u64(output, coupon->used_at);
        buffer_append_string(output, ",\"prize_name\":");
        buffer_append_json_string(output, coupon->prize_name);
        buffer_append_string(output, ",\"claim_code\":");
        buffer_append_json_string(output, coupon->claim_code);
        buffer_append_char(output, '}');
    }

    buffer_append_string(output, "],\"history\":[");
    for (u32 index = state->history_count; index > 0; --index) {
        const history_entry *entry = &state->history[index - 1];
        if (index < state->history_count) {
            buffer_append_char(output, ',');
        }
        buffer_append_string(output, "{\"timestamp\":");
        buffer_append_u64(output, entry->timestamp);
        buffer_append_string(output, ",\"token\":");
        buffer_append_json_string(output, entry->token);
        buffer_append_string(output, ",\"note\":");
        buffer_append_json_string(output, entry->note);
        buffer_append_string(output, ",\"prize_name\":");
        buffer_append_json_string(output, entry->prize_name);
        buffer_append_string(output, ",\"claim_code\":");
        buffer_append_json_string(output, entry->claim_code);
        buffer_append_char(output, '}');
    }
    buffer_append_string(output, "]}");
}

//
//  @NOTE: Request handlers
//
internal_function b32
is_admin_authorized(const http_request *request, const char *expected_key) {
    return(strings_equal(request->admin_key, expected_key));
}

internal_function void
handle_spin_status(s32 client_socket, const http_request *request, const ruleta_state *state, string_buffer *body_buffer, string_buffer *header_buffer) {
    char token[COUPON_TOKEN_CAPACITY];
    extract_query_param(request->query, "token", token, sizeof(token));

    buffer_reset(body_buffer);
    buffer_append_string(body_buffer, "{\"ok\":true,\"prizes\":");
    append_public_prizes_json(body_buffer, state);

    s32 coupon_index = find_coupon_index(state, token);
    if (coupon_index < 0) {
        buffer_append_string(body_buffer, ",\"status\":\"invalid\"}");
        send_http_json_response(client_socket, 200, "OK", body_buffer->data, body_buffer->used, header_buffer);
        return;
    }

    const coupon_entry *coupon = &state->coupons[coupon_index];
    if (coupon->used) {
        buffer_append_string(body_buffer, ",\"status\":\"used\",\"prize_name\":");
        buffer_append_json_string(body_buffer, coupon->prize_name);
        buffer_append_string(body_buffer, ",\"claim_code\":");
        buffer_append_json_string(body_buffer, coupon->claim_code);
        buffer_append_string(body_buffer, ",\"note\":");
        buffer_append_json_string(body_buffer, coupon->note);
        buffer_append_char(body_buffer, '}');
        send_http_json_response(client_socket, 200, "OK", body_buffer->data, body_buffer->used, header_buffer);
        return;
    }

    b32 has_available_prize = 0;
    for (u32 index = 0; index < state->prize_count; ++index) {
        if (state->prizes[index].stock > 0 && state->prizes[index].weight > 0) {
            has_available_prize = 1;
            break;
        }
    }

    if (!has_available_prize) {
        buffer_append_string(body_buffer, ",\"status\":\"empty\"}");
    } else {
        buffer_append_string(body_buffer, ",\"status\":\"valid\",\"note\":");
        buffer_append_json_string(body_buffer, coupon->note);
        buffer_append_char(body_buffer, '}');
    }
    send_http_json_response(client_socket, 200, "OK", body_buffer->data, body_buffer->used, header_buffer);
}

internal_function void
handle_spin_execute(s32 client_socket, const http_request *request, ruleta_state *state, string_buffer *body_buffer, string_buffer *header_buffer) {
    char token[COUPON_TOKEN_CAPACITY];
    zero_struct(token);
    if (!json_get_string(request->body, request->body + request->body_length, "token", token, sizeof(token))) {
        send_json_error(client_socket, 400, "Bad Request", "Falta el token del cupon", body_buffer, header_buffer);
        return;
    }

    s32 coupon_index = find_coupon_index(state, token);
    if (coupon_index < 0) {
        send_json_error(client_socket, 404, "Not Found", "Enlace invalido o inexistente", body_buffer, header_buffer);
        return;
    }

    coupon_entry *coupon = &state->coupons[coupon_index];
    if (coupon->used) {
        buffer_reset(body_buffer);
        buffer_append_string(body_buffer, "{\"ok\":false,\"status\":\"used\",\"prize_name\":");
        buffer_append_json_string(body_buffer, coupon->prize_name);
        buffer_append_string(body_buffer, ",\"claim_code\":");
        buffer_append_json_string(body_buffer, coupon->claim_code);
        buffer_append_string(body_buffer, ",\"error\":\"Este enlace ya fue utilizado\"}");
        send_http_json_response(client_socket, 409, "Conflict", body_buffer->data, body_buffer->used, header_buffer);
        return;
    }

    s32 prize_index = pick_weighted_prize_index(state);
    if (prize_index < 0) {
        send_json_error(client_socket, 409, "Conflict", "No hay premios con stock disponible", body_buffer, header_buffer);
        return;
    }

    prize_entry *prize = &state->prizes[prize_index];
    prize->stock -= 1;
    prize->won_count += 1;

    u64 now = current_unix_seconds();
    coupon->used = 1;
    coupon->used_at = now;
    coupon->prize_id = prize->id;
    coupon->prize_index = prize_index;
    copy_c_string(prize->name, coupon->prize_name, PRIZE_NAME_CAPACITY);
    generate_claim_code(coupon->claim_code, CLAIM_CODE_CAPACITY);

    if (state->history_count < MAX_HISTORY) {
        history_entry *record = &state->history[state->history_count];
        zero_struct(*record);
        record->timestamp = now;
        record->prize_id = prize->id;
        copy_c_string(coupon->token, record->token, COUPON_TOKEN_CAPACITY);
        copy_c_string(coupon->note, record->note, COUPON_NOTE_CAPACITY);
        copy_c_string(coupon->claim_code, record->claim_code, CLAIM_CODE_CAPACITY);
        copy_c_string(prize->name, record->prize_name, PRIZE_NAME_CAPACITY);
        state->history_count += 1;
    }

    save_state_atomic(state, STATE_FILE_PATH, STATE_TEMP_PATH);

    buffer_reset(body_buffer);
    buffer_append_string(body_buffer, "{\"ok\":true,\"prize_index\":");
    buffer_append_s64(body_buffer, (s64) prize_index);
    buffer_append_string(body_buffer, ",\"prize_id\":");
    buffer_append_u64(body_buffer, (u64) prize->id);
    buffer_append_string(body_buffer, ",\"prize_name\":");
    buffer_append_json_string(body_buffer, prize->name);
    buffer_append_string(body_buffer, ",\"prize_color\":");
    buffer_append_json_string(body_buffer, prize->color);
    buffer_append_string(body_buffer, ",\"claim_code\":");
    buffer_append_json_string(body_buffer, coupon->claim_code);
    buffer_append_char(body_buffer, '}');
    send_http_json_response(client_socket, 200, "OK", body_buffer->data, body_buffer->used, header_buffer);
}

internal_function void
handle_admin_update_prizes(s32 client_socket, const http_request *request, ruleta_state *state, string_buffer *body_buffer, string_buffer *header_buffer) {
    const char *body_end = request->body + request->body_length;
    const char *array_start = 0;
    if (!json_find_key_value(request->body, body_end, "prizes", &array_start)) {
        send_json_error(client_socket, 400, "Bad Request", "Falta la lista de premios", body_buffer, header_buffer);
        return;
    }

    json_skip_whitespace(&array_start, body_end);
    if (array_start >= body_end || *array_start != '[') {
        send_json_error(client_socket, 400, "Bad Request", "Formato de premios invalido", body_buffer, header_buffer);
        return;
    }

    prize_entry updated_prizes[MAX_PRIZES];
    zero_array(MAX_PRIZES, updated_prizes);
    u32 updated_count = 0;
    u32 next_id = state->next_prize_id;

    const char *cursor = array_start + 1;
    while (cursor < body_end && updated_count < MAX_PRIZES) {
        json_skip_whitespace(&cursor, body_end);
        if (cursor >= body_end || *cursor == ']') {
            break;
        }
        if (*cursor == ',') {
            ++cursor;
            continue;
        }
        if (*cursor != '{') {
            ++cursor;
            continue;
        }

        const char *object_start = cursor;
        s32 depth = 0;
        const char *object_end = cursor;
        while (object_end < body_end) {
            if (*object_end == '"') {
                char skip_buffer[128];
                json_parse_string(&object_end, body_end, skip_buffer, sizeof(skip_buffer));
                continue;
            }
            if (*object_end == '{') { ++depth; }
            else if (*object_end == '}') {
                --depth;
                if (depth == 0) {
                    ++object_end;
                    break;
                }
            }
            ++object_end;
        }

        prize_entry *target = &updated_prizes[updated_count];
        s64 parsed_id = 0;
        s64 parsed_weight = 10;
        s64 parsed_stock = 0;
        char parsed_name[PRIZE_NAME_CAPACITY];
        char parsed_color[PRIZE_COLOR_CAPACITY];
        zero_struct(parsed_name);
        zero_struct(parsed_color);

        json_get_s64(object_start, object_end, "id", &parsed_id);
        json_get_s64(object_start, object_end, "weight", &parsed_weight);
        json_get_s64(object_start, object_end, "stock", &parsed_stock);
        json_get_string(object_start, object_end, "name", parsed_name, sizeof(parsed_name));
        json_get_string(object_start, object_end, "color", parsed_color, sizeof(parsed_color));

        if (parsed_name[0] != '\0') {
            if (parsed_weight < 0) { parsed_weight = 0; }
            if (parsed_stock < 0) { parsed_stock = 0; }
            if (parsed_color[0] == '\0') {
                copy_c_string("#164234", parsed_color, sizeof(parsed_color));
            }

            if (parsed_id > 0) {
                target->id = (u32) parsed_id;
                for (u32 old_index = 0; old_index < state->prize_count; ++old_index) {
                    if (state->prizes[old_index].id == target->id) {
                        target->won_count = state->prizes[old_index].won_count;
                        break;
                    }
                }
                if (target->id >= next_id) {
                    next_id = target->id + 1;
                }
            } else {
                target->id = next_id;
                next_id += 1;
            }

            target->weight = (u32) parsed_weight;
            target->stock = (s32) parsed_stock;
            copy_c_string(parsed_name, target->name, PRIZE_NAME_CAPACITY);
            copy_c_string(parsed_color, target->color, PRIZE_COLOR_CAPACITY);
            updated_count += 1;
        }

        cursor = object_end;
    }

    if (updated_count == 0) {
        send_json_error(client_socket, 400, "Bad Request", "Debe existir al menos un premio", body_buffer, header_buffer);
        return;
    }

    state->next_prize_id = next_id;
    state->prize_count = updated_count;
    copy(updated_prizes, state->prizes, (umm) updated_count * sizeof(prize_entry));
    save_state_atomic(state, STATE_FILE_PATH, STATE_TEMP_PATH);

    buffer_reset(body_buffer);
    append_admin_state_json(body_buffer, state);
    send_http_json_response(client_socket, 200, "OK", body_buffer->data, body_buffer->used, header_buffer);
}

internal_function void
handle_admin_create_coupons(s32 client_socket, const http_request *request, ruleta_state *state, string_buffer *body_buffer, string_buffer *header_buffer) {
    const char *body_end = request->body + request->body_length;
    char note[COUPON_NOTE_CAPACITY];
    zero_struct(note);
    json_get_string(request->body, body_end, "note", note, sizeof(note));

    s64 count = 1;
    if (json_get_s64(request->body, body_end, "count", &count)) {
        if (count < 1) { count = 1; }
        if (count > 50) { count = 50; }
    }

    u64 now = current_unix_seconds();
    buffer_reset(body_buffer);
    buffer_append_string(body_buffer, "{\"ok\":true,\"created\":[");

    s64 created_count = 0;
    for (s64 iteration = 0; iteration < count; ++iteration) {
        if (state->coupon_count >= MAX_COUPONS) {
            break;
        }
        coupon_entry *coupon = &state->coupons[state->coupon_count];
        zero_struct(*coupon);
        coupon->active = 1;
        coupon->used = 0;
        coupon->created_at = now;
        coupon->prize_index = -1;
        copy_c_string(note, coupon->note, COUPON_NOTE_CAPACITY);

        for (u32 attempt = 0; attempt < 16; ++attempt) {
            generate_coupon_token(coupon->token, 12);
            if (find_coupon_index(state, coupon->token) < 0) {
                break;
            }
        }

        state->coupon_count += 1;

        if (created_count > 0) {
            buffer_append_char(body_buffer, ',');
        }
        buffer_append_string(body_buffer, "{\"token\":");
        buffer_append_json_string(body_buffer, coupon->token);
        buffer_append_string(body_buffer, ",\"note\":");
        buffer_append_json_string(body_buffer, coupon->note);
        buffer_append_char(body_buffer, '}');
        created_count += 1;
    }

    buffer_append_string(body_buffer, "]}");
    save_state_atomic(state, STATE_FILE_PATH, STATE_TEMP_PATH);
    send_http_json_response(client_socket, 200, "OK", body_buffer->data, body_buffer->used, header_buffer);
}

internal_function void
handle_admin_delete_coupon(s32 client_socket, const http_request *request, ruleta_state *state, string_buffer *body_buffer, string_buffer *header_buffer) {
    char token[COUPON_TOKEN_CAPACITY];
    extract_query_param(request->query, "token", token, sizeof(token));
    s32 coupon_index = find_coupon_index(state, token);
    if (coupon_index < 0) {
        send_json_error(client_socket, 404, "Not Found", "Cupon no encontrado", body_buffer, header_buffer);
        return;
    }
    state->coupons[coupon_index].active = 0;
    save_state_atomic(state, STATE_FILE_PATH, STATE_TEMP_PATH);

    buffer_reset(body_buffer);
    buffer_append_string(body_buffer, "{\"ok\":true}");
    send_http_json_response(client_socket, 200, "OK", body_buffer->data, body_buffer->used, header_buffer);
}

internal_function void
handle_admin_reset_history(s32 client_socket, ruleta_state *state, string_buffer *body_buffer, string_buffer *header_buffer) {
    state->history_count = 0;
    for (u32 index = 0; index < state->prize_count; ++index) {
        state->prizes[index].won_count = 0;
    }
    save_state_atomic(state, STATE_FILE_PATH, STATE_TEMP_PATH);

    buffer_reset(body_buffer);
    buffer_append_string(body_buffer, "{\"ok\":true}");
    send_http_json_response(client_socket, 200, "OK", body_buffer->data, body_buffer->used, header_buffer);
}

internal_function void
route_http_request(s32 client_socket, const http_request *request, ruleta_state *state, const char *admin_key, string_buffer *body_buffer, string_buffer *header_buffer) {
    if (strings_equal(request->method, "OPTIONS")) {
        send_cors_preflight(client_socket, header_buffer);
        return;
    }

    if (strings_equal(request->method, "GET") && strings_equal(request->path, "/api/health")) {
        buffer_reset(body_buffer);
        buffer_append_string(body_buffer, "{\"ok\":true}");
        send_http_json_response(client_socket, 200, "OK", body_buffer->data, body_buffer->used, header_buffer);
        return;
    }

    if (strings_equal(request->method, "GET") && strings_equal(request->path, "/api/prizes")) {
        buffer_reset(body_buffer);
        buffer_append_string(body_buffer, "{\"ok\":true,\"prizes\":");
        append_public_prizes_json(body_buffer, state);
        buffer_append_char(body_buffer, '}');
        send_http_json_response(client_socket, 200, "OK", body_buffer->data, body_buffer->used, header_buffer);
        return;
    }

    if (strings_equal(request->method, "GET") && strings_equal(request->path, "/api/spin/status")) {
        handle_spin_status(client_socket, request, state, body_buffer, header_buffer);
        return;
    }

    if (strings_equal(request->method, "POST") && strings_equal(request->path, "/api/spin")) {
        handle_spin_execute(client_socket, request, state, body_buffer, header_buffer);
        return;
    }

    if (string_starts_with(request->path, "/api/admin/")) {
        if (!is_admin_authorized(request, admin_key)) {
            send_json_error(client_socket, 401, "Unauthorized", "Clave de administrador invalida", body_buffer, header_buffer);
            return;
        }
        if (strings_equal(request->method, "GET") && strings_equal(request->path, "/api/admin/state")) {
            buffer_reset(body_buffer);
            append_admin_state_json(body_buffer, state);
            send_http_json_response(client_socket, 200, "OK", body_buffer->data, body_buffer->used, header_buffer);
            return;
        }
        if (strings_equal(request->method, "POST") && strings_equal(request->path, "/api/admin/prizes")) {
            handle_admin_update_prizes(client_socket, request, state, body_buffer, header_buffer);
            return;
        }
        if (strings_equal(request->method, "POST") && strings_equal(request->path, "/api/admin/coupons")) {
            handle_admin_create_coupons(client_socket, request, state, body_buffer, header_buffer);
            return;
        }
        if (strings_equal(request->method, "DELETE") && strings_equal(request->path, "/api/admin/coupons")) {
            handle_admin_delete_coupon(client_socket, request, state, body_buffer, header_buffer);
            return;
        }
        if (strings_equal(request->method, "POST") && strings_equal(request->path, "/api/admin/reset_history")) {
            handle_admin_reset_history(client_socket, state, body_buffer, header_buffer);
            return;
        }
    }

    send_json_error(client_socket, 404, "Not Found", "Ruta no encontrada", body_buffer, header_buffer);
}

//
//  @NOTE: Server entry point with single upfront mmap arena
//
s32
main(void) {
    signal(SIGINT, handle_shutdown_signal);
    signal(SIGTERM, handle_shutdown_signal);
    signal(SIGPIPE, SIG_IGN);

    umm arena_size = (umm) megabytes(8);
    void *arena_memory = mmap(0, arena_size, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANONYMOUS, -1, 0);
    if (arena_memory == MAP_FAILED) {
        fprintf(stderr, "Failed to allocate arena memory\n");
        return(1);
    }

    memory_arena arena;
    initialize_arena(&arena, arena_memory, arena_size);

    ruleta_state *state = push_struct(&arena, ruleta_state);
    char *request_memory = push_array(&arena, MAX_REQUEST_SIZE, char);
    char *response_body_memory = push_array(&arena, MAX_RESPONSE_SIZE, char);
    char *response_header_memory = push_array(&arena, 4096, char);

    if (!state || !request_memory || !response_body_memory || !response_header_memory) {
        fprintf(stderr, "Arena capacity exceeded during boot\n");
        return(1);
    }

    if (!load_state_from_disk(state, STATE_FILE_PATH)) {
        seed_default_state(state);
        save_state_atomic(state, STATE_FILE_PATH, STATE_TEMP_PATH);
    }

    u16 listen_port = parse_port_env();
    const char *admin_key = get_admin_key_env();

    s32 server_socket = socket(AF_INET, SOCK_STREAM, 0);
    if (server_socket < 0) {
        fprintf(stderr, "Failed to create TCP socket\n");
        return(1);
    }

    s32 reuse_option = 1;
    setsockopt(server_socket, SOL_SOCKET, SO_REUSEADDR, &reuse_option, sizeof(reuse_option));

    struct sockaddr_in server_address;
    zero_struct(server_address);
    server_address.sin_family = AF_INET;
    server_address.sin_addr.s_addr = INADDR_ANY;
    server_address.sin_port = htons(listen_port);

    if (bind(server_socket, (struct sockaddr *) &server_address, sizeof(server_address)) < 0) {
        fprintf(stderr, "Failed to bind port %u (errno=%d)\n", (u32) listen_port, errno);
        close(server_socket);
        return(1);
    }

    if (listen(server_socket, 64) < 0) {
        fprintf(stderr, "Failed to listen on socket\n");
        close(server_socket);
        return(1);
    }

    printf("Ruleta backend listening on port %u\n", (u32) listen_port);
    fflush(stdout);

    string_buffer body_buffer;
    body_buffer.data = response_body_memory;
    body_buffer.capacity = MAX_RESPONSE_SIZE;
    body_buffer.used = 0;

    string_buffer header_buffer;
    header_buffer.data = response_header_memory;
    header_buffer.capacity = 4096;
    header_buffer.used = 0;

    while (global_running) {
        struct sockaddr_in client_address;
        socklen_t client_length = sizeof(client_address);
        s32 client_socket = accept(server_socket, (struct sockaddr *) &client_address, &client_length);
        if (client_socket < 0) {
            if (errno == EINTR) {
                continue;
            }
            break;
        }

        struct timeval socket_timeout;
        socket_timeout.tv_sec = 5;
        socket_timeout.tv_usec = 0;
        setsockopt(client_socket, SOL_SOCKET, SO_RCVTIMEO, &socket_timeout, sizeof(socket_timeout));
        setsockopt(client_socket, SOL_SOCKET, SO_SNDTIMEO, &socket_timeout, sizeof(socket_timeout));

        umm total_received = 0;
        while (total_received + 1 < MAX_REQUEST_SIZE) {
            ssize_t received = read(client_socket, request_memory + total_received, MAX_REQUEST_SIZE - 1 - total_received);
            if (received <= 0) {
                break;
            }
            total_received += (umm) received;
            request_memory[total_received] = '\0';

            b32 headers_complete = 0;
            umm header_end = 0;
            for (umm index = 0; index + 3 < total_received; ++index) {
                if (request_memory[index] == '\r' && request_memory[index + 1] == '\n' &&
                    request_memory[index + 2] == '\r' && request_memory[index + 3] == '\n') {
                    headers_complete = 1;
                    header_end = index + 4;
                    break;
                }
            }
            if (headers_complete) {
                umm content_length = 0;
                for (umm index = 0; index + 15 < header_end; ++index) {
                    if (strings_equal_case_insensitive_length(request_memory + index, 15, "Content-Length:")) {
                        umm pos = index + 15;
                        while (pos < header_end && request_memory[pos] == ' ') {
                            ++pos;
                        }
                        while (pos < header_end && request_memory[pos] >= '0' && request_memory[pos] <= '9') {
                            content_length = content_length * 10u + (umm) (request_memory[pos] - '0');
                            ++pos;
                        }
                        break;
                    }
                }
                if (total_received >= header_end + content_length) {
                    break;
                }
            }
        }

        if (total_received > 0) {
            http_request request;
            if (parse_http_request(request_memory, total_received, &request)) {
                route_http_request(client_socket, &request, state, admin_key, &body_buffer, &header_buffer);
            } else {
                send_json_error(client_socket, 400, "Bad Request", "Solicitud HTTP invalida", &body_buffer, &header_buffer);
            }
        }

        close(client_socket);
    }

    close(server_socket);
    munmap(arena_memory, arena_size);
    return(0);
}
