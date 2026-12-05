<a id="set-up-the-downloaded-lida-executable"></a>
# Set up the downloaded Codex Security Red executable

These instructions use the prebuilt executable installed by the plugin. No Codex Security Red
source checkout, Go installation, or build is needed on the execution host.
The Codex Security Red executable includes its pinned Codex runtime and matching companions,
extracts them into a versioned user cache, and launches that copy. The execution
host needs no separate Codex installation or `PATH` configuration. The plugin
uses the current desktop or host Codex login to authenticate the initial Codex Security Red
download; that Codex installation does not need to be replaced.

## Check the actual executable

Use the path printed by the installer on the selected Linux execution host.
Run preflight and runtime checks as the same user used for campaign commands.
Resolve any symlink there so the AppArmor attachment matches the actual binary:

```sh
LIDA_BIN='/absolute/path/printed/by/the/installer'
LIDA_BIN=$(readlink -f -- "$LIDA_BIN")
printf '%s\n' "$LIDA_BIN"
"$LIDA_BIN" codex status
"$LIDA_BIN" login --device-auth  # If its private runtime is not authenticated.
"$LIDA_BIN" doctor
```

Use the campaign's model and selected cache location with `doctor`. Complete
device login in the human's browser; do not transfer credential files. Run these
commands as the intended Codex Security Red user, without sudo.

The packaged preflight probes namespaces using `unshare`. AppArmor can deny
`unshare` while allowing Codex Security Red, so a namespace-only preflight failure is not a
definitive result for the installed executable. Continue installation and use
`doctor` to check Codex Security Red's actual sandbox permissions. A campaign should start only
after those checks pass.

## AppArmor setup through the bootstrap

On hosts with Ubuntu's unprivileged-user-namespace restriction enabled, the
bootstrap runs the installed executable's `_apparmor-profile` diagnostic as the
execution user. This needs no Codex login. An existing named policy is left
unchanged; `doctor` remains the check of whether that policy permits Codex Security Red to run.

For an unconfined executable, the bootstrap adapts the packaged profile to the
resolved executable path and uses existing noninteractive sudo access to install
and load it. Both local Linux and SSH setup use the same procedure; Node is not
needed on the SSH host. The bootstrap also runs this step when reusing a binary,
so rerunning it can complete an earlier installation.

The bootstrap preserves different existing profile files and loaded profiles.
If sudo needs a password or administrator action is required, it reports that
the binary is installed but setup is incomplete and prints a reviewable command.
For SSH, the command opens a terminal for remote sudo authentication. Run it from
an interactive terminal, then rerun the bootstrap and `doctor` as the ordinary
execution user. Do not run the complete bootstrap or `doctor` under sudo.

Older binaries without `_apparmor-profile` cannot be configured automatically.
Update Codex Security Red through its native updater when authorized, then rerun the bootstrap,
or use the administrator procedure below. A binary release containing the
diagnostic must be published before automatic setup is available to customers.

## If administrator setup is still required

On Ubuntu hosts that restrict unprivileged user namespaces, use the packaged
[Codex Security Red AppArmor template](../apparmor/lida). It is the existing Codex Security Red profile,
copied unchanged from the repository. Its example attachment is
`/home/dev-user/lida/lida`; this must be adapted to the resolved `LIDA_BIN` path
above before installation.

1. Copy the template to a working file on the execution host. For SSH hosts,
   transfer `<plugin-root>/apparmor/lida` with ordinary SCP; the plugin itself
   need not be installed remotely.
2. Edit only the executable attachment on the `profile lida ...` line to match
   the resolved absolute executable path. Preserve the profile name, flags,
   includes, and `userns,` rule. Use AppArmor path quoting/escaping if needed;
   do not replace the attachment with a directory-wide wildcard. Review the
   resulting file against the template before loading it.
3. Have the host administrator apply the reviewed executable-specific profile.
   If the host already has a `lida` profile, review that existing configuration
   before replacing it. With authorization for this host change, the existing
   setup commands are:

   ```sh
   LIDA_PROFILE='/absolute/path/to/the/reviewed/profile'
   sudo install -o root -g root -m 0644 "$LIDA_PROFILE" /etc/apparmor.d/lida
   sudo apparmor_parser -r /etc/apparmor.d/lida
   ```

4. Run `"$LIDA_BIN" doctor` again as the intended user. The profile is tied to
   that path; if the executable is later moved, review its attachment again.

Do not disable AppArmor or change system-wide user-namespace restrictions to
make the checks pass.
If `doctor` reports a different problem, use its diagnostic rather than assuming
AppArmor is responsible.
