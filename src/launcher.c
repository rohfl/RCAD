// SPDX-License-Identifier: GPL-3.0-or-later
#include <errno.h>
#include <limits.h>
#include <mach-o/dyld.h>
#include <stdio.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>

static int private_directory(const char *path) {
    struct stat info;
    if (mkdir(path, 0700) && errno != EEXIST) return -1;
    if (lstat(path, &info)) return -1;
    if (!S_ISDIR(info.st_mode) || info.st_uid != getuid() || (info.st_mode & 0077)) {
        errno = EACCES;
        return -1;
    }
    return 0;
}

int main(int argc, char **argv) {
    char executable[PATH_MAX], engine[PATH_MAX], plugins[PATH_MAX], settings[PATH_MAX], mailbox[PATH_MAX];
    const char *temp = getenv("TMPDIR");
    if (!temp || !*temp) temp = "/tmp";
    uint32_t size = sizeof(executable);
    const char *home = getenv("HOME");
    int has_config = 0;
    for (int i = 1; i + 1 < argc; i++) {
        if (strcmp(argv[i], "-config") == 0) has_config = 1;
    }
    if (_NSGetExecutablePath(executable, &size) || (!has_config && !home)) {
        fputs("RCad could not resolve its app or user directory.\n", stderr);
        return 1;
    }
    char *name = strrchr(executable, '/');
    if (!name) return 1;
    *name = 0;
    if (snprintf(engine, sizeof(engine), "%s/RCadEngine", executable) >= (int)sizeof(engine) ||
        snprintf(plugins, sizeof(plugins), "%s/../PlugIns", executable) >= (int)sizeof(plugins) ||
        (!has_config && snprintf(settings, sizeof(settings), "%s/Library/Preferences/RCad", home) >=
            (int)sizeof(settings))) {
        fputs("RCad path is too long.\n", stderr);
        return 1;
    }
    if (!has_config && mkdir(settings, 0700) && errno != EEXIST) {
        perror("RCad preferences");
        return 1;
    }

    if (snprintf(mailbox, sizeof(mailbox), "%s/rcad-mcp-v1", temp) >= (int)sizeof(mailbox) ||
        private_directory(mailbox)) {
        perror("RCad MCP directory");
        return 1;
    }

    if (setenv("QT_PLUGIN_PATH", plugins, 1)) {
        perror("RCad plug-in path");
        return 1;
    }

    char **args = calloc((size_t)argc + 5, sizeof(*args));
    if (!args) return 1;
    args[0] = engine;
    args[1] = "-app-id";
    args[2] = "org.rcad.desktop";
    int next = 3;
    if (!has_config) {
        args[next++] = "-config";
        args[next++] = settings;
    }
    for (int i = 1; i < argc; i++) args[next++] = argv[i];

    execv(engine, args);
    perror("RCadEngine");
    return 1;
}
