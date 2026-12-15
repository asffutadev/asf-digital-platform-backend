export function splitMemberName(name: string | null | undefined) {
  const [firstName, ...remainingName] = (name ?? "").trim().split(/\s+/).filter(Boolean);

  return {
    firstName: firstName ?? null,
    lastName: remainingName.length > 0 ? remainingName.join(" ") : null,
  };
}
