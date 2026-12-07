// Unit tests that exercise full-platform navigation or registers assume every module is enabled.
process.env.ENABLED_MODULES = process.env.ENABLED_MODULES ?? "all";