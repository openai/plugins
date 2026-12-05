#!/bin/sh
# Check basic host prerequisites before downloading or building Codex Security Red.
set -eu

usage() {
    cat <<'EOF'
Usage: scripts/preflight.sh [--cache-dir PATH]

Check Linux/amd64, writable runtime and bundled Codex caches, and unprivileged
namespaces/private procfs. The 1.1 GB runtime-cache check is a lower bound;
a fresh bundled Codex extraction needs additional space.
Run as the user who will run Codex Security Red, without sudo. Uses standard Linux tools
including util-linux's unshare; no Codex Security Red binary, Go, or Node is required.

  --cache-dir PATH  Cache to check (default: $XDG_CACHE_HOME/lida or ~/.cache/lida)
  -h, --help        Show this help

Exit status: 0 if these checks pass, 1 if any fail, 2 for invalid arguments.
Only a temporary cache write probe is created and removed. No settings change.
After installing Codex Security Red, run `lida login` and `lida doctor` to verify Codex Security Red's
authentication, required Codex capabilities, sandboxes, and embedded assets.
Trusted Access for Cyber models must also be enabled for your account.
EOF
}

cache_dir=${XDG_CACHE_HOME:-${HOME:+$HOME/.cache}}
cache_dir=${cache_dir:+$cache_dir/lida}
while [ "$#" -gt 0 ]; do
    case "$1" in
        --cache-dir)
            if [ "$#" -lt 2 ] || [ -z "$2" ]; then
                printf '%s\n' 'preflight: --cache-dir requires a path' >&2
                exit 2
            fi
            cache_dir=$2
            shift 2
            ;;
        -h|--help) usage; exit 0 ;;
        *) printf 'preflight: unknown argument: %s (see --help)\n' "$1" >&2; exit 2 ;;
    esac
done

status=0
pass() { printf 'PASS  %s\n' "$*"; }
fail() { printf 'FAIL  %s\n' "$*"; status=1; }

if [ "$(uname -s)" != Linux ] || [ "$(uname -m)" != x86_64 ]; then
    fail 'Codex Security Red requires Linux/amd64. Use an x86_64 Linux VM.'
    exit 1
fi
pass 'Linux/amd64'

# Check the closest existing parent without creating the runtime cache itself.
cache_probe=
trap '[ -z "$cache_probe" ] || rm -f -- "$cache_probe"' 0
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM
if [ -z "$cache_dir" ]; then
    fail 'Set HOME or XDG_CACHE_HOME, or pass --cache-dir PATH.'
else
    case "$cache_dir" in
        /*) ;;
        *) cache_dir=$PWD/$cache_dir ;;
    esac
    cache_parent=$cache_dir
    while [ ! -e "$cache_parent" ] && [ ! -L "$cache_parent" ]; do
        cache_parent=$(dirname -- "$cache_parent")
    done
    if [ -L "$cache_dir" ] || [ ! -d "$cache_parent" ]; then
        fail "Cache must be a real directory or have a directory parent: $cache_dir"
    elif cache_probe=$(mktemp "$cache_parent/.lida-preflight.XXXXXX" 2>/dev/null); then
        rm -f -- "$cache_probe"
        cache_probe=
        pass "Cache storage is writable: $cache_dir"
        free_kb=$(LC_ALL=C df -Pk -- "$cache_parent" 2>/dev/null | awk 'NR == 2 {print $4}')
        case "$free_kb" in
            ''|*[!0-9]*) fail 'Could not determine free space on the cache filesystem.' ;;
            *)
                if [ "$free_kb" -ge 1100000 ]; then
                    pass 'At least approximately 1.1 GB free; allow additional space for bundled Codex extraction'
                else
                    fail 'The runtime cache needs at least approximately 1.1 GB free plus bundled Codex extraction space; free space or choose --cache-dir PATH.'
                fi
                ;;
        esac
    else
        fail "Cache storage is not writable: $cache_dir"
    fi
fi

# --cache-dir moves the runtime only. Go's os.UserCacheDir still selects this
# location for the pinned Codex package, so check it independently.
codex_cache=${XDG_CACHE_HOME:-${HOME:+$HOME/.cache}}
codex_cache=${codex_cache:+$codex_cache/lida/codex}
if [ -z "$codex_cache" ]; then
    fail 'Set HOME or XDG_CACHE_HOME for the bundled Codex cache.'
else
    case "$codex_cache" in
        /*) ;;
        *) codex_cache=$PWD/$codex_cache ;;
    esac
    codex_parent=$codex_cache
    while [ ! -e "$codex_parent" ] && [ ! -L "$codex_parent" ]; do
        codex_parent=$(dirname -- "$codex_parent")
    done
    if [ -L "$codex_cache" ] || [ ! -d "$codex_parent" ]; then
        fail "Bundled Codex cache must have a real directory parent: $codex_cache"
    elif cache_probe=$(mktemp "$codex_parent/.lida-preflight.XXXXXX" 2>/dev/null); then
        rm -f -- "$cache_probe"
        cache_probe=
        pass "Bundled Codex cache storage is writable: $codex_cache"
        free_kb=$(LC_ALL=C df -Pk -- "$codex_parent" 2>/dev/null | awk 'NR == 2 {print $4}')
        case "$free_kb" in
            ''|*[!0-9]*) fail 'Could not determine free space for the bundled Codex cache.' ;;
            *)
                if [ "$free_kb" -ge 300000 ]; then
                    pass 'At least approximately 300 MB free for bundled Codex extraction'
                else
                    fail 'The bundled Codex cache needs at least approximately 300 MB free; free space or set XDG_CACHE_HOME.'
                fi
                ;;
        esac
    else
        fail "Bundled Codex cache storage is not writable: $codex_cache"
    fi
fi

if [ "$(id -u)" -eq 0 ]; then
    fail 'Run this check without sudo as the intended Codex Security Red user; root cannot verify unprivileged access.'
elif ! command -v unshare >/dev/null 2>&1; then
    fail 'Install util-linux (unshare) to probe namespace and private-procfs support.'
elif unshare --user --map-root-user --mount --net --pid --fork --mount-proc true 2>/dev/null; then
    pass 'Unprivileged user/mount/network/PID namespaces and private procfs'
else
    fail 'Namespace/private-procfs probe failed. Use a compatible VM; nested containers may block it.'
    printf '%s\n' '      AppArmor may block unshare while allowing Codex Security Red. See README.md for the executable-specific profile and confirm with lida doctor.'
fi

printf '\n%s\n' 'Next: run lida login, then lida doctor with the installed executable (and the same --cache-dir, if set).'
printf '%s\n' 'These basic checks do not verify authentication, Cyber model access, or the complete Codex Security Red sandboxes.'
exit "$status"
