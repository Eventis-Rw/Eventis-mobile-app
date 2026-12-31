/** Routes that only read public Eventis content. Private sections still require an account. */
export function isGuestRoute(segments: readonly string[]): boolean {
  const [section, page] = segments;
  if (!section || ["assistant", "auth", "invite", "legal", "onboarding", "presentation-splash", "scanner", "search"].includes(section)) return true;
  if (section === "event") return segments.length === 2 && (page === "[id]" || /^[0-9a-f-]{36}$/i.test(page));
  return (
    section === "(tabs)" &&
    (!page ||
      page === "index" ||
      page === "chat-entry" ||
      page === "create-entry" ||
      page === "findlove" ||
      page === "live")
  );
}

export type AccountAction = "login" | "like" | "comment" | "share" | "save" | "chat" | "create" | "book" | "continue";
export const ACCOUNT_ACTION_COPY: Record<AccountAction, { title: string; message: string }> = {
  login: { title: "Login / Signup", message: "You'll be able to follow organizers, get recommendations and other nice things." },
  like: { title: "Login / Signup", message: "You'll be able to follow organizers, get recommendations and other nice things." },
  comment: { title: "Login / Signup", message: "You'll be able to follow organizers, get recommendations and other nice things." },
  share: { title: "Login / Signup", message: "You'll be able to follow organizers, get recommendations and other nice things." },
  save: { title: "Login / Signup", message: "You'll be able to follow organizers, get recommendations and other nice things." },
  chat: { title: "Login / Signup", message: "You'll be able to follow organizers, get recommendations and other nice things." },
  create: { title: "Login / Signup", message: "You'll be able to follow organizers, get recommendations and other nice things." },
  book: { title: "Login / Signup", message: "You'll be able to follow organizers, get recommendations and other nice things." },
  continue: { title: "Login / Signup", message: "You'll be able to follow organizers, get recommendations and other nice things." },
};
