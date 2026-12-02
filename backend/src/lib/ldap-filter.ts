/** Escapes a value for use inside an LDAP search filter (RFC 4515). */
export function escapeLdapFilter(value: string): string {
  return value.replace(/[\\*()\0]/g, (character) => {
    switch (character) {
      case "\\":
        return "\\5c";
      case "*":
        return "\\2a";
      case "(":
        return "\\28";
      case ")":
        return "\\29";
      default:
        return "\\00";
    }
  });
}
