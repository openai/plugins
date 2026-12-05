import { readFile } from 'node:fs/promises';

// Render the shipped profile for one executable, preserving literal path names.
export function renderAppArmorProfile(template, path) {
  const attachment = `"${path.replace(/[\\"*?\[\]{}^@\x00-\x1f\x7f]/g, (character) => {
    const code = character.charCodeAt(0);
    return code < 32 || code === 127
      ? `\\x${code.toString(16).padStart(2, '0')}`
      : `\\${character}`;
  })}"`;
  const declaration = /^profile lida \S+ flags=\(unconfined\) \{$/m;
  if (!declaration.test(template)) throw new Error('The packaged Codex Security Red AppArmor template has an unexpected profile declaration.');
  return template.replace(declaration, () => `profile lida ${attachment} flags=(unconfined) {`);
}

function quote(value) {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

export function appArmorAdminCommand(profile, host) {
  const command = `sudo sh -c ${quote(appArmorInstallScript(profile))}`;
  return host ? `ssh -t -- ${quote(host)} ${quote(command)}` : command;
}

// run executes a shell script as the normal execution user, locally or over
// ordinary SSH. Only the profile installer below is elevated.
export async function setupAppArmor(path, {
  run, host, log = console.log,
  readTemplate = () => readFile(new URL('../apparmor/lida', import.meta.url), 'utf8'),
} = {}) {
  let profile;
  try {
    const output = await run(`set -eu
if [ ! -e /sys/module/apparmor/parameters/enabled ] ||
   [ ! -e /proc/sys/kernel/apparmor_restrict_unprivileged_userns ]; then
  printf 'not-required\\000'
  exit 0
fi
if [ "$(cat /sys/module/apparmor/parameters/enabled)" != Y ] ||
   [ "$(cat /proc/sys/kernel/apparmor_restrict_unprivileged_userns)" != 1 ]; then
  printf 'not-required\\000'
  exit 0
fi
lida_executable=$(readlink -f -- ${quote(path)})
if ! lida_label=$("$lida_executable" _apparmor-profile 2>/dev/null); then
  printf 'unavailable\\000%s\\000' "$lida_executable"
  exit 0
fi
printf 'required\\000%s\\000%s\\000' "$lida_executable" "$lida_label"
`);
    if (output === 'not-required\0') {
      log('AppArmor: this host does not require a user-namespace exception.');
      return;
    }
    const fields = output.split('\0');
    if (fields[0] === 'unavailable' && fields.length === 3 && fields[2] === '') {
      log('Codex Security Red is installed; automatic AppArmor setup needs a release with the _apparmor-profile diagnostic.');
      log(`Update ${fields[1]} on the execution host and rerun the bootstrap, or follow docs/HOST_SETUP.md for administrator setup.`);
      return;
    }
    if (fields.length !== 4 || fields[0] !== 'required' || !fields[1].startsWith('/') || !fields[2] || fields[3] !== '') {
      throw new Error('Could not determine the installed executable\'s AppArmor policy.');
    }
    const [, executable, label] = fields;
    if (label !== 'unconfined') {
      log(`AppArmor: Codex Security Red already uses ${JSON.stringify(label)}; existing policy left unchanged. Run doctor to verify host readiness.`);
      return;
    }
    profile = renderAppArmorProfile(await readTemplate(), executable);
    log(`Setting up the AppArmor user-namespace exception for ${executable}:`);
    log(profile.trimEnd());
    const script = quote(appArmorInstallScript(profile));
    const applied = await run(`if [ "$(id -u)" = 0 ]; then sh -c ${script}; else sudo -n -- sh -c ${script}; fi`);
    if (applied.trim()) log(applied.trimEnd());
    const active = (await run(`${quote(executable)} _apparmor-profile`)).trimEnd();
    if (active !== 'lida (unconfined)') {
      throw new Error(`The executable reports AppArmor policy ${JSON.stringify(active)} after setup; administrator review is required.`);
    }
    log('AppArmor exception verified for the installed executable. Run doctor as the normal user to finish checking host readiness.');
  } catch (error) {
    log(`Codex Security Red is installed; AppArmor setup is incomplete: ${error.message}`);
    if (profile) {
      log('An administrator can review and run this command (existing conflicting profiles will be preserved):');
      log(appArmorAdminCommand(profile, host));
    } else {
      log('Follow docs/HOST_SETUP.md for administrator setup, then rerun the bootstrap and doctor.');
    }
  }
}

// This script runs as the administrator. It creates the exact profile without
// replacing a file or an in-kernel profile, plus a shared installation lock.
export function appArmorInstallScript(profile, {
  profilePath = '/etc/apparmor.d/lida',
  profilesPath = '/sys/kernel/security/apparmor/profiles',
} = {}) {
  return `set -eu
lida_profile=${quote(profilePath)}
lida_profiles=${quote(profilesPath)}
# Keep the lock file: unlinking it could let two installers lock different
# inodes. The kernel releases the lock when this process and its children exit.
umask 077
exec 9>>"$(dirname -- "$lida_profile")/.lida.lock"
flock -x 9
lida_staging=$(mktemp "$(dirname -- "$lida_profile")/.lida.XXXXXX")
trap 'rm -f -- "$lida_staging"' EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM
printf '%s' ${quote(profile)} > "$lida_staging"
chmod 0644 "$lida_staging"
apparmor_parser -Q -K "$lida_staging"
if [ ! -r "$lida_profiles" ]; then
  printf 'Cannot inspect loaded AppArmor profiles; administrator review is required.\\n' >&2
  exit 1
fi
lida_loaded=no
if grep -q '^lida (' "$lida_profiles"; then lida_loaded=yes; fi
if [ -e "$lida_profile" ] || [ -L "$lida_profile" ]; then
  if [ -L "$lida_profile" ] || ! cmp -s -- "$lida_staging" "$lida_profile"; then
    printf 'Existing Codex Security Red AppArmor configuration differs; left unchanged for administrator review.\\n' >&2
    exit 1
  fi
  if [ "$lida_loaded" = yes ]; then
    printf 'Matching Codex Security Red AppArmor configuration already exists; loaded policy left unchanged.\\n'
    exit 0
  fi
elif [ "$lida_loaded" = yes ]; then
  printf 'A Codex Security Red AppArmor profile is already loaded without a matching file; left unchanged for administrator review.\\n' >&2
  exit 1
fi
lida_created=no
if ln -T -- "$lida_staging" "$lida_profile" 2>/dev/null; then
  lida_created=yes
elif [ -L "$lida_profile" ] || ! cmp -s -- "$lida_staging" "$lida_profile"; then
  printf 'Codex Security Red AppArmor configuration changed during setup; left unchanged for administrator review.\\n' >&2
  exit 1
fi
# --add refuses a profile created concurrently, including a loaded-only one.
if ! apparmor_parser --add -K "$lida_staging"; then
  if [ "$lida_created" = yes ] && [ "$lida_profile" -ef "$lida_staging" ]; then
    rm -- "$lida_profile"
  fi
  printf 'Codex Security Red is installed, but its AppArmor profile could not be loaded.\\n' >&2
  exit 1
fi
printf 'Codex Security Red AppArmor profile installed and loaded.\\n'
`;
}
