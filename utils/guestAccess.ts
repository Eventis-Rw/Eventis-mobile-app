/** Routes that only read public Eventis content. Private sections still require an account. */
export function isGuestRoute(segments: readonly string[]): boolean {
  const [section, page] = segments;
  if (!section || ["auth", "invite", "onboarding", "presentation-splash", "search"].includes(section)) return true;
  if (section === "event") return segments.length === 2 && (page === "[id]" || /^[0-9a-f-]{36}$/i.test(page));
  return section === "(tabs)" && (!page || page === "index");
}

export type AccountAction = "like" | "comment" | "share" | "save" | "chat" | "create" | "book" | "continue";
export const ACCOUNT_ACTION_COPY: Record<AccountAction, { title: string; message: string }> = {
  like: { title: "Like what you see?", message: "Log in or create an account to like events and support the organisers you love." },
  comment: { title: "Join the conversation", message: "Log in or create an account to read and add comments." },
  share: { title: "Make plans together", message: "Log in or create an account to share this event with your people." },
  save: { title: "Keep this one for later", message: "Log in or create an account to save events and build your own plans." },
  chat: { title: "Connect on Eventis", message: "Log in or create an account to start conversations." },
  create: { title: "Bring people together", message: "Log in or create an account to start creating on Eventis." },
  book: { title: "Ready to go?", message: "Log in or create an account to continue to tickets." },
  continue: { title: "Your next chapter starts here", message: "Log in or create an account to unlock more of Eventis. You can keep browsing for free." },
};
