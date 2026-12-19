#ifndef RULETA_STATE_H
#define RULETA_STATE_H

#include "ruleta_types.h"

#include <fcntl.h>
#include <stdio.h>
#include <unistd.h>
#include <time.h>
#include <sys/stat.h>

#define RULETA_FILE_MAGIC      0x544C5552u
#define RULETA_FILE_VERSION    1u
#define MAX_PRIZES             24
#define MAX_COUPONS            4096
#define MAX_HISTORY            4096
#define PRIZE_NAME_CAPACITY    64
#define PRIZE_COLOR_CAPACITY   16
#define COUPON_TOKEN_CAPACITY  32
#define COUPON_NOTE_CAPACITY   64
#define CLAIM_CODE_CAPACITY    16

//
//  @NOTE: Persistent binary state layout (single source of truth)
//
struct prize_entry {
    u32 id;
    u32 weight;
    s32 stock;
    u32 won_count;
    char name[PRIZE_NAME_CAPACITY];
    char color[PRIZE_COLOR_CAPACITY];
};

struct coupon_entry {
    u32 active;
    u32 used;
    u64 created_at;
    u64 used_at;
    u32 prize_id;
    s32 prize_index;
    char token[COUPON_TOKEN_CAPACITY];
    char note[COUPON_NOTE_CAPACITY];
    char claim_code[CLAIM_CODE_CAPACITY];
    char prize_name[PRIZE_NAME_CAPACITY];
};

struct history_entry {
    u64 timestamp;
    u32 prize_id;
    char token[COUPON_TOKEN_CAPACITY];
    char note[COUPON_NOTE_CAPACITY];
    char claim_code[CLAIM_CODE_CAPACITY];
    char prize_name[PRIZE_NAME_CAPACITY];
};

struct ruleta_state_header {
    u32 magic;
    u32 version;
    u32 next_prize_id;
    u32 prize_count;
    u32 coupon_count;
    u32 history_count;
};

struct ruleta_state {
    u32 next_prize_id;
    u32 prize_count;
    u32 coupon_count;
    u32 history_count;
    prize_entry prizes[MAX_PRIZES];
    coupon_entry coupons[MAX_COUPONS];
    history_entry history[MAX_HISTORY];
};

//
//  @NOTE: Cryptographic random helpers from /dev/urandom
//
internal_function b32
read_random_bytes(void *buffer, umm byte_count) {
    s32 descriptor = open("/dev/urandom", O_RDONLY);
    if (descriptor < 0) {
        return(0);
    }
    u8 *destination = (u8 *) buffer;
    umm total_read = 0;
    while (total_read < byte_count) {
        ssize_t result = read(descriptor, destination + total_read, byte_count - total_read);
        if (result <= 0) {
            close(descriptor);
            return(0);
        }
        total_read += (umm) result;
    }
    close(descriptor);
    return(1);
}

internal_function u64
random_u64(void) {
    u64 value = 0;
    if (!read_random_bytes(&value, sizeof(value))) {
        struct timespec current_time;
        clock_gettime(CLOCK_REALTIME, &current_time);
        value = ((u64) current_time.tv_sec * 1000003u) ^ (u64) current_time.tv_nsec;
    }
    return(value);
}

internal_function void
generate_coupon_token(char *destination, umm length) {
    const char alphabet[] = "abcdefghijkmnpqrstuvwxyz23456789";
    u8 random_bytes[COUPON_TOKEN_CAPACITY];
    if (length >= COUPON_TOKEN_CAPACITY) {
        length = COUPON_TOKEN_CAPACITY - 1;
    }
    read_random_bytes(random_bytes, length);
    for (umm index = 0; index < length; ++index) {
        destination[index] = alphabet[random_bytes[index] % 32];
    }
    destination[length] = '\0';
}

internal_function void
generate_claim_code(char *destination, umm capacity) {
    const char alphabet[] = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    u8 random_bytes[8];
    if (capacity < 10) {
        if (capacity > 0) {
            destination[0] = '\0';
        }
        return;
    }
    read_random_bytes(random_bytes, 8);
    destination[0] = alphabet[random_bytes[0] % 32];
    destination[1] = alphabet[random_bytes[1] % 32];
    destination[2] = alphabet[random_bytes[2] % 32];
    destination[3] = alphabet[random_bytes[3] % 32];
    destination[4] = '-';
    destination[5] = alphabet[random_bytes[4] % 32];
    destination[6] = alphabet[random_bytes[5] % 32];
    destination[7] = alphabet[random_bytes[6] % 32];
    destination[8] = alphabet[random_bytes[7] % 32];
    destination[9] = '\0';
}

internal_function u64
current_unix_seconds(void) {
    struct timespec current_time;
    clock_gettime(CLOCK_REALTIME, &current_time);
    return((u64) current_time.tv_sec);
}

//
//  @NOTE: Default festive prizes seeded on first boot
//
internal_function void
set_default_prize(prize_entry *prize, u32 id, const char *name, const char *color, u32 weight, s32 stock) {
    zero_struct(*prize);
    prize->id = id;
    prize->weight = weight;
    prize->stock = stock;
    prize->won_count = 0;
    copy_c_string(name, prize->name, PRIZE_NAME_CAPACITY);
    copy_c_string(color, prize->color, PRIZE_COLOR_CAPACITY);
}

internal_function void
seed_default_state(ruleta_state *state) {
    zero_struct(*state);
    state->next_prize_id = 11;
    state->prize_count = 10;

    set_default_prize(&state->prizes[0],  1, "Hamburguesa Simple Gratis", "#9E1116", 4,  5);
    set_default_prize(&state->prizes[1],  2, "Cerveza Gratis",            "#171311", 10, 15);
    set_default_prize(&state->prizes[2],  3, "20% OFF Proxima Compra",    "#9E1116", 18, 40);
    set_default_prize(&state->prizes[3],  4, "Papas Gratis",              "#171311", 10, 15);
    set_default_prize(&state->prizes[4],  5, "15% OFF Proxima Compra",    "#9E1116", 22, 60);
    set_default_prize(&state->prizes[5],  6, "Upgrade Medallon Doble",    "#171311", 12, 20);
    set_default_prize(&state->prizes[6],  7, "Papas con Salsa Gratis",    "#9E1116", 8,  12);
    set_default_prize(&state->prizes[7],  8, "50% OFF Hamburguesa",       "#9E1116", 5,  8);
    set_default_prize(&state->prizes[8],  9, "Volve a Girar",             "#171311", 6,  20);
    set_default_prize(&state->prizes[9], 10, "Papas con Salsa Gratis",    "#9E1116", 5,  10);
}

//
//  @NOTE: Atomic write-to-temp + rename persistence (Pocketaxy pattern)
//
internal_function b32
write_all_bytes(s32 descriptor, const void *buffer, umm byte_count) {
    const u8 *source = (const u8 *) buffer;
    umm total_written = 0;
    while (total_written < byte_count) {
        ssize_t result = write(descriptor, source + total_written, byte_count - total_written);
        if (result <= 0) {
            return(0);
        }
        total_written += (umm) result;
    }
    return(1);
}

internal_function b32
read_all_bytes(s32 descriptor, void *buffer, umm byte_count) {
    u8 *destination = (u8 *) buffer;
    umm total_read = 0;
    while (total_read < byte_count) {
        ssize_t result = read(descriptor, destination + total_read, byte_count - total_read);
        if (result <= 0) {
            return(0);
        }
        total_read += (umm) result;
    }
    return(1);
}

internal_function b32
save_state_atomic(const ruleta_state *state, const char *file_path, const char *temp_path) {
    s32 descriptor = open(temp_path, O_WRONLY | O_CREAT | O_TRUNC, 0640);
    if (descriptor < 0) {
        return(0);
    }

    ruleta_state_header header;
    zero_struct(header);
    header.magic = RULETA_FILE_MAGIC;
    header.version = RULETA_FILE_VERSION;
    header.next_prize_id = state->next_prize_id;
    header.prize_count = state->prize_count;
    header.coupon_count = state->coupon_count;
    header.history_count = state->history_count;

    b32 ok = write_all_bytes(descriptor, &header, sizeof(header));
    if (ok) {
        ok = write_all_bytes(descriptor, state->prizes, (umm) state->prize_count * sizeof(prize_entry));
    }
    if (ok) {
        ok = write_all_bytes(descriptor, state->coupons, (umm) state->coupon_count * sizeof(coupon_entry));
    }
    if (ok) {
        ok = write_all_bytes(descriptor, state->history, (umm) state->history_count * sizeof(history_entry));
    }
    if (ok) {
        fsync(descriptor);
    }
    close(descriptor);

    if (!ok) {
        unlink(temp_path);
        return(0);
    }
    if (rename(temp_path, file_path) != 0) {
        unlink(temp_path);
        return(0);
    }
    return(1);
}

internal_function b32
load_state_from_disk(ruleta_state *state, const char *file_path) {
    s32 descriptor = open(file_path, O_RDONLY);
    if (descriptor < 0) {
        return(0);
    }

    ruleta_state_header header;
    zero_struct(header);
    if (!read_all_bytes(descriptor, &header, sizeof(header))) {
        close(descriptor);
        return(0);
    }

    if (header.magic != RULETA_FILE_MAGIC || header.version != RULETA_FILE_VERSION ||
        header.prize_count > MAX_PRIZES || header.coupon_count > MAX_COUPONS || header.history_count > MAX_HISTORY) {
        close(descriptor);
        return(0);
    }

    zero_struct(*state);
    state->next_prize_id = header.next_prize_id;
    state->prize_count = header.prize_count;
    state->coupon_count = header.coupon_count;
    state->history_count = header.history_count;

    b32 ok = read_all_bytes(descriptor, state->prizes, (umm) state->prize_count * sizeof(prize_entry));
    if (ok) {
        ok = read_all_bytes(descriptor, state->coupons, (umm) state->coupon_count * sizeof(coupon_entry));
    }
    if (ok) {
        ok = read_all_bytes(descriptor, state->history, (umm) state->history_count * sizeof(history_entry));
    }
    close(descriptor);
    return(ok);
}

//
//  @NOTE: Lookup and weighted spin selection (stock-aware)
//
internal_function s32
find_coupon_index(const ruleta_state *state, const char *token) {
    if (!token || token[0] == '\0') {
        return(-1);
    }
    for (u32 index = 0; index < state->coupon_count; ++index) {
        if (state->coupons[index].active && strings_equal(state->coupons[index].token, token)) {
            return((s32) index);
        }
    }
    return(-1);
}

internal_function s32
pick_weighted_prize_index(const ruleta_state *state) {
    u64 total_weight = 0;
    for (u32 index = 0; index < state->prize_count; ++index) {
        if (state->prizes[index].stock > 0 && state->prizes[index].weight > 0) {
            total_weight += (u64) state->prizes[index].weight;
        }
    }
    if (total_weight == 0) {
        return(-1);
    }

    u64 roll = random_u64() % total_weight;
    u64 cumulative = 0;
    for (u32 index = 0; index < state->prize_count; ++index) {
        if (state->prizes[index].stock > 0 && state->prizes[index].weight > 0) {
            cumulative += (u64) state->prizes[index].weight;
            if (roll < cumulative) {
                return((s32) index);
            }
        }
    }
    return(-1);
}

#endif
