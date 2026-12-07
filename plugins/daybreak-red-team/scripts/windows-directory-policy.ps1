# Read-only policy shared with in-memory descriptor regression tests.
# https://learn.microsoft.com/windows/win32/fileio/file-access-rights-constants
# https://learn.microsoft.com/windows/win32/secauthz/ace-inheritance-rules
function Assert-ControlledDirectoryAcl($acl, $trusted, $allowSiblingCreation = $true, $driveRoot = $false) {
    # Windows can assign the drive root to the Windows Modules Installer service.
    # Recognize that owner only here. Its access rules still pass the ordinary checks.
    $owner = $acl.GetOwner([Security.Principal.SecurityIdentifier]).Value
    $installerRoot = $driveRoot -and $owner -eq 'S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464'
    if ($trusted -notcontains $owner -and -not $installerRoot) { throw 'Ancestor owner' }
    $descriptor = [Security.AccessControl.RawSecurityDescriptor]::new($acl.GetSecurityDescriptorBinaryForm(), 0)
    if ($null -eq $descriptor.DiscretionaryAcl) { throw 'Unrestricted ancestor DACL' }
    foreach ($ace in $descriptor.DiscretionaryAcl) {
        if ($ace.AceType -eq [Security.AccessControl.AceType]::AccessDenied) { continue }
        if ($ace.AceType -ne [Security.AccessControl.AceType]::AccessAllowed) { throw 'Unsupported ancestor ACE' }
        # Windows PowerShell cannot bitwise-and the byte-backed enum values
        # directly. Compare integer flags without changing the ACL policy.
        if (([int]$ace.AceFlags -band [int][Security.AccessControl.AceFlags]::InheritOnly) -ne 0) { continue }
        if ($trusted -contains $ace.SecurityIdentifier.Value) { continue }
        # Creating a sibling (ADD_FILE/ADD_SUBDIRECTORY) does not grant
        # replacement of an existing protected child. Reject DELETE,
        # DELETE_CHILD, WRITE_DAC/OWNER, WRITE_EA/ATTRIBUTES and generic
        # write/all. Child ACLs are checked separately before use.
        $mutationMask = if ($allowSiblingCreation) { 0x500D0150 } else { 0x500D0156 }
        if (($ace.AccessMask -band $mutationMask) -ne 0) { throw 'Shared ancestor mutation' }
    }
}
