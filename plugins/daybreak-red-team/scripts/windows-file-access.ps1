param([ValidateSet('private', 'executable', 'local-file', 'local-directory', 'private-directory', 'controlled-directory', 'secure-directory', 'secure-file', 'secure-tree')][string]$Mode)
$ErrorActionPreference = 'Stop'
$stage = 'path'
[Console]::Error.WriteLine('LIDA_ACL_PROGRESS=' + $stage)
$localPath = $null
try {
    $path = $env:LIDA_CHECK_PATH
    if ($path -notmatch '^[A-Za-z]:[\\/]' -or $path.Length -gt 4096) { throw 'Invalid path' }
    $path = $path.Replace('/', '\')
    $parts = $path.Substring(3).TrimEnd('\').Split('\')
    foreach ($part in $parts) {
        if ($path.Length -eq 3) { break }
        if (-not $part -or $part -match '[<>:"|?*\x00-\x1f\x7f]' -or $part -match '[. ]$' -or
            $part -match '^(con|conin\$|conout\$|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)') { throw 'Invalid path' }
    }
    $stage = 'locality-compile'
    [Console]::Error.WriteLine('LIDA_ACL_PROGRESS=' + $stage)
    # Walk from the drive root without following reparse points. Retain ancestor
    # handles without write/delete sharing until ACL inspection is finished.
    $nativeSource = @'
using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32.SafeHandles;
public sealed class LidaLocalPath : IDisposable {
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern uint QueryDosDevice(string name, StringBuilder target, int capacity);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    static extern uint GetDriveType(string root);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern SafeFileHandle CreateFile(string name, uint access, uint share, IntPtr security,
        uint disposition, uint flags, IntPtr template);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool GetFileInformationByHandleEx(SafeFileHandle handle, int kind,
        out AttributeTagInfo info, uint size);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern uint GetFinalPathNameByHandle(SafeFileHandle handle, StringBuilder name, uint size, uint flags);
    [StructLayout(LayoutKind.Sequential)]
    struct AttributeTagInfo { public uint Attributes; public uint Tag; }
    readonly List<SafeFileHandle> handles = new List<SafeFileHandle>();
    public static LidaLocalPath Open(string path) {
        var result = new LidaLocalPath();
        try {
            string root = path.Substring(0, 3);
            var device = new StringBuilder(32768);
            // Reject mapped drives and DOS-device aliases before opening anything.
            if (QueryDosDevice(root.Substring(0, 2), device, device.Capacity) == 0 ||
                !System.Text.RegularExpressions.Regex.IsMatch(device.ToString(), @"^\\Device\\HarddiskVolume[0-9]+$") ||
                GetDriveType(root) != 3) throw new IOException("Nonlocal volume");
            string current = root;
            var names = new List<string>();
            names.Add(root);
            foreach (string part in path.Substring(3).Split(new char[] {'\\'}, StringSplitOptions.RemoveEmptyEntries)) {
                current = Path.Combine(current, part);
                names.Add(current);
            }
            foreach (string name in names) {
                // FILE_READ_ATTRIBUTES, FILE_SHARE_READ, OPEN_EXISTING,
                // FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT.
                var handle = CreateFile(name, 0x80, 1, IntPtr.Zero, 3, 0x02200000, IntPtr.Zero);
                result.handles.Add(handle);
                AttributeTagInfo info;
                if (handle.IsInvalid) {
                    int error = Marshal.GetLastWin32Error();
                    // Ancestors already passed the no-reparse locality walk.
                    if (error == 2 || error == 3) throw new FileNotFoundException();
                    throw new IOException("Unsafe local path");
                }
                if (!GetFileInformationByHandleEx(handle, 9, out info, 8) ||
                    (info.Attributes & 0x400) != 0) throw new IOException("Unsafe local path");
                var final = new StringBuilder(32768);
                uint length = GetFinalPathNameByHandle(handle, final, (uint)final.Capacity, 0);
                if (length == 0 || length >= final.Capacity ||
                    !final.ToString().StartsWith(@"\\?\" + root, StringComparison.OrdinalIgnoreCase) ||
                    GetDriveType(final.ToString().Substring(4, 3)) != 3) throw new IOException("Nonlocal handle");
            }
            return result;
        } catch { result.Dispose(); throw; }
    }
    public void Dispose() {
        for (int i = handles.Count - 1; i >= 0; i--) handles[i].Dispose();
        handles.Clear();
    }
}
'@
    # Use the framework compiler directly, avoiding PowerShell module discovery
    # in the helper's deliberately restricted environment.
    $compiler = [Microsoft.CSharp.CSharpCodeProvider]::new()
    try {
        $options = [CodeDom.Compiler.CompilerParameters]::new()
        $options.GenerateInMemory = $true
        [void]$options.ReferencedAssemblies.Add('System.dll')
        $compiled = $compiler.CompileAssemblyFromSource($options, $nativeSource)
        if ($compiled.Errors.HasErrors) { throw 'Native helper compilation failed' }
        $nativeType = $compiled.CompiledAssembly.GetType('LidaLocalPath')
    } finally { $compiler.Dispose() }
    $stage = 'locality-open'
    [Console]::Error.WriteLine('LIDA_ACL_PROGRESS=' + $stage)
    $localPath = $nativeType::Open($path)
    if ($Mode -eq 'local-directory' -or $Mode -eq 'local-file') {
        $isDirectory = ([IO.File]::GetAttributes($path) -band [IO.FileAttributes]::Directory) -ne 0
        if ($isDirectory -ne ($Mode -eq 'local-directory')) { throw 'Unexpected file type' }
        [Console]::Out.Write('ok')
        return
    }
    $stage = 'identity'
    [Console]::Error.WriteLine('LIDA_ACL_PROGRESS=' + $stage)
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $stage = 'identity-sid'
    [Console]::Error.WriteLine('LIDA_ACL_PROGRESS=' + $stage)
    $sid = $identity.User
    $trusted = @($sid.Value, 'S-1-5-18', 'S-1-5-32-544')
    if ($Mode -eq 'private-directory' -or $Mode -eq 'controlled-directory') {
        # LidaLocalPath retains no-write/no-delete-sharing handles for the whole
        # path during this read-only walk. Never follow a junction or mapped drive.
        $stage = 'acl-validate'
        . ([IO.Path]::Combine($PSScriptRoot, 'windows-directory-policy.ps1'))
        $entry = [IO.DirectoryInfo]::new($path)
        if (-not $entry.Exists) { throw 'Not directory' }
        $isLeaf = $true
        while ($null -ne $entry) {
            $ancestor = $entry.GetAccessControl()
            $driveRoot = -not $isLeaf -and $null -eq $entry.Parent
            Assert-ControlledDirectoryAcl $ancestor $trusted (-not $isLeaf) $driveRoot
            $isLeaf = $false
            $entry = $entry.Parent
        }
        if ($Mode -eq 'controlled-directory') {
            [Console]::Out.Write('ok')
            return
        }
    }
    $stage = 'identity-role'
    [Console]::Error.WriteLine('LIDA_ACL_PROGRESS=' + $stage)
    $administrator = ([Security.Principal.WindowsPrincipal]::new($identity)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
    $stage = 'item-read'
    [Console]::Error.WriteLine('LIDA_ACL_PROGRESS=' + $stage)
    # Avoid provider/cmdlet discovery in this deliberately restricted process.
    $attributes = [IO.File]::GetAttributes($path)
    $item = if (($attributes -band [IO.FileAttributes]::Directory) -ne 0) {
        [IO.DirectoryInfo]::new($path)
    } else {
        [IO.FileInfo]::new($path)
    }
    if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { throw 'Reparse point' }
    $stage = 'acl-read'
    [Console]::Error.WriteLine('LIDA_ACL_PROGRESS=' + $stage)
    $acl = $item.GetAccessControl()
    $owner = $acl.GetOwner([Security.Principal.SecurityIdentifier]).Value
    $creating = $Mode.StartsWith('secure-')
    # Only creation helpers can set ownership. Elevated processes may create
    # files with the Administrators group as their default owner.
    $stage = 'owner'
    [Console]::Error.WriteLine('LIDA_ACL_PROGRESS=' + $stage)
    if ($owner -ne $sid.Value -and -not ($creating -and $administrator -and $owner -eq 'S-1-5-32-544')) { throw 'Owner' }
    function Set-PrivateCreatedItem($entry) {
        if (($entry.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { throw 'Reparse point' }
        if (($entry -is [IO.DirectoryInfo])) {
            $private = [Security.AccessControl.DirectorySecurity]::new()
            $rule = [Security.AccessControl.FileSystemAccessRule]::new($sid, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')
        } else {
            $private = [Security.AccessControl.FileSecurity]::new()
            $rule = [Security.AccessControl.FileSystemAccessRule]::new($sid, 'FullControl', 'Allow')
        }
        $private.SetOwner($sid)
        $private.SetAccessRuleProtection($true, $false)
        $private.AddAccessRule($rule)
        $entry.SetAccessControl($private)
    }
    if ($creating) {
        if ($Mode -eq 'secure-file' -and ($item -is [IO.DirectoryInfo])) { throw 'Not file' }
        if ($Mode -ne 'secure-file' -and -not ($item -is [IO.DirectoryInfo])) { throw 'Not directory' }
        if ($Mode -eq 'secure-directory' -and @($item.EnumerateFileSystemInfos()).Count -ne 0) { throw 'Not empty' }
        # secure-tree is used only for a fresh TAR extraction into an already
        # private parent; never for an existing operator-selected run.
        $stage = 'acl-write'
        [Console]::Error.WriteLine('LIDA_ACL_PROGRESS=' + $stage)
        $pending = [Collections.Generic.Stack[object]]::new()
        $pending.Push($item)
        $count = 0
        while ($pending.Count -gt 0) {
            $entry = $pending.Pop()
            $count++
            if ($count -gt 8192) { throw 'Too many entries' }
            Set-PrivateCreatedItem $entry
            if ($Mode -eq 'secure-tree' -and ($entry -is [IO.DirectoryInfo])) {
                foreach ($child in $entry.EnumerateFileSystemInfos()) {
                    if ($count + $pending.Count -ge 8192) { throw 'Too many entries' }
                    $pending.Push($child)
                }
            }
        }
        $acl = $item.GetAccessControl()
    }
    $stage = 'acl-validate'
    [Console]::Error.WriteLine('LIDA_ACL_PROGRESS=' + $stage)
    $descriptor = [Security.AccessControl.RawSecurityDescriptor]::new($acl.GetSecurityDescriptorBinaryForm(), 0)
    if ($null -eq $descriptor.DiscretionaryAcl) { throw 'Unrestricted DACL' }
    foreach ($ace in $descriptor.DiscretionaryAcl) {
        if ($ace.AceType -eq [Security.AccessControl.AceType]::AccessDenied) { continue }
        if ($ace.AceType -ne [Security.AccessControl.AceType]::AccessAllowed) { throw 'Unsupported ACE' }
        if ($trusted -contains $ace.SecurityIdentifier.Value) { continue }
        # Executables may be readable by other users, but cannot be writable.
        $writeMask = 0x500D0156
        if ($Mode -ne 'executable' -and $ace.AccessMask -ne 0) { throw 'Shared access' }
        if (($ace.AccessMask -band $writeMask) -ne 0) { throw 'Shared write access' }
    }
    if ($Mode -eq 'executable' -and ($item -is [IO.DirectoryInfo])) { throw 'Not executable file' }
    [Console]::Out.Write('ok')
} catch {
    $failure = $_.Exception
    if ($stage -eq 'locality-open' -and $failure.GetBaseException() -is [IO.FileNotFoundException]) {
        $failure = $failure.GetBaseException()
    }
    [Console]::Error.Write('LIDA_ACL_STAGE=' + $stage + ';TYPE=' + $failure.GetType().Name)
    exit 1
} finally {
    if ($null -ne $localPath) { $localPath.Dispose() }
}
