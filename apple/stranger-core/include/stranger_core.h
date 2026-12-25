#ifndef STRANGER_CORE_H
#define STRANGER_CORE_H

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

/**
 * Callback invoked by the Rust lwIP userspace stack whenever an egress IP
 * packet is ready to be written back into NEPacketTunnelFlow.
 */
typedef void (*StrangerWritePacketFn)(void *ctx, const uint8_t *data, size_t len);

/**
 * Starts the embedded meow-rs proxy kernel and userspace lwIP TUN stack.
 *
 * Returns 0 on success, non-zero on error (writing a UTF-8 diagnostic into
 * err_buf when provided).
 */
int32_t stranger_core_start(
    const char *home_dir,
    const char *config_path,
    const char *controller_addr,
    const char *controller_secret,
    void *write_ctx,
    StrangerWritePacketFn write_cb,
    char *err_buf,
    size_t err_len
);

/**
 * Hot-reloads routing rules, proxies, and providers from config_path.
 *
 * Returns 0 on success, non-zero on error.
 */
int32_t stranger_core_reload(
    const char *config_path,
    const char *controller_addr,
    const char *controller_secret,
    char *err_buf,
    size_t err_len
);

/**
 * Stops the userspace TUN stack, listeners, and REST controller cleanly.
 * Blocks until lwIP teardown completes so write_ctx can be safely released.
 */
void stranger_core_stop(void);

/**
 * Feeds one raw IPv4/IPv6 packet read from NEPacketTunnelFlow into the lwIP stack.
 *
 * Returns 0 if enqueued, non-zero if dropped or stack not running.
 */
int32_t stranger_core_tun_ingest(const uint8_t *data, size_t len);

/**
 * Returns 1 if both the meow-rs engine and userspace TUN stack are active, else 0.
 */
int32_t stranger_core_is_running(void);

/**
 * Writes current throughput and totals as JSON into out_buf.
 * Returns number of bytes written (excluding NUL), or negative on error.
 */
int32_t stranger_core_traffic_json(char *out_buf, size_t out_len);

/**
 * Writes the embedded meow-rs core version string into out_buf.
 * Returns number of bytes written (excluding NUL), or negative on error.
 */
int32_t stranger_core_version(char *out_buf, size_t out_len);

/**
 * Returns approximate resident memory usage in bytes (0 if unavailable).
 */
uint64_t stranger_core_memory_bytes(void);

#ifdef __cplusplus
}
#endif

#endif /* STRANGER_CORE_H */
