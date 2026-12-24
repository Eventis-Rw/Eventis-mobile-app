export type EventCategory =
  | "All"
  | "Music"
  | "Sports"
  | "Business"
  | "Food"
  | "Tech"
  | "Art"
  | "Nightlife"
  | "Community"
  | (string & {});

export interface Event {
  id: string;
  /** Publisher identity when supplied by the events source. */
  ownerId?: string;
  organisationId?: string;
  title: string;
  category: EventCategory;
  description: string;
  location: string;
  latitude?: number;
  longitude?: number;
  radiusMeters?: number;
  city: string;
  date: string;
  time: string;
  endTime: string;
  endDate?: string;
  price: number;
  currency: string;
  organizer: string;
  organizerAvatarUrl?: string;
  organizerWebsite?: string;
  attendees: number;
  capacity: number;
  image: string;
  tags: string[];
  isFeatured: boolean;
  isSponsored: boolean;
  isPaid: boolean;
  distance: number;
  rating: number;
  reviewCount: number;
  /** Legacy supplied total; cards use measured detail views until server counting is defined. */
  viewCount?: number;
  savesCount?: number;
  interactions?: { liked: boolean; likeCount: number; commentCount: number };
  /** Organizer notes (dress code, entry rules, what to bring), one per item. Not in the events API yet. */
  instructions?: string[];
  /** Luma-style in-app ticketing metadata (optional until returned by backend). */
  ticketingMode?: "in_app" | "external";
  rsvpEnabled?: boolean;
  requiresApproval?: boolean;
}

export interface Organizer {
  id: string;
  name: string;
  type: "business" | "individual";
  avatar: string;
  eventsCount: number;
  verified: boolean;
}

// Fallback list; EventsContext replaces it with the API's categories when available.
export const CATEGORIES: EventCategory[] = [
  "All",
  "Music",
  "Sports",
  "Business",
  "Food",
  "Tech",
  "Art",
  "Nightlife",
  "Community",
];
