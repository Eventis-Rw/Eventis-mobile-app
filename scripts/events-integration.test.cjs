const { test, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

process.env.EXPO_PUBLIC_USE_EVENTS_API = "true";

const calls = [];
const record = (overrides = {}) => ({
  id: "event-1",
  event_id: "event-1",
  title: "Kigali Music Night",
  description: "Live music",
  cover_image: "https://cdn.eventis.rw/event.jpg",
  category: "Music",
  location: "Kigali Arena",
  city: "Kigali",
  start_date: "2026-12-10",
  time: "18:30",
  end_date: null,
  end_time: null,
  status: "published",
  capacity: 250,
  is_paid: true,
  price_minor: "5000",
  currency: "RWF",
  booking_url: "https://tickets.eventis.rw",
  instructions: "Bring an ID",
  tags: ["music"],
  organisation_id: null,
  views_count: 21,
  rating_avg: 4.5,
  review_count: 4,
  poster_id: "poster-1",
  created_at: "2026-11-01T10:00:00.000Z",
  updated_at: "2026-11-02T10:00:00.000Z",
  ...overrides,
});

const api = {
  get: async (url) => {
    calls.push({ method: "GET", url });
    throw new Error(`Unexpected GET ${url}`);
  },
  postForm: async (url, body) => {
    calls.push({ method: "POST", url, body });
    return record();
  },
  patch: async (url, body) => {
    calls.push({ method: "PATCH", url, body });
    return record({ title: body.title, status: body.status ?? "published" });
  },
  delete: async (url) => { calls.push({ method: "DELETE", url }); },
  patchForm: async (url, body) => {
    calls.push({ method: "PATCH_FORM", url, body });
    return record();
  },
};

class FakeFormData {
  parts = new Map();
  append(key, value, filename) {
    this.parts.set(key, { value, filename });
  }
}

function loadEventApi() {
  const source = fs.readFileSync(path.join(__dirname, "..", "services", "eventApi.ts"), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;
  const exportsObject = {};
  new Function("require", "exports", "process", compiled)(
    (name) => {
      if (name === "@/constants/events") {
        return {
          CATEGORIES: ["All", "Music", "Sports", "Business", "Food", "Tech", "Art", "Nightlife", "Community"],
        };
      }
      if (name === "expo-file-system") return { File: class FakeFile {} };
      if (name === "react-native") return { Platform: { OS: "web" } };
      if (name === "@/utils/apiClient") return { api };
      throw new Error(`Unexpected dependency: ${name}`);
    },
    exportsObject,
    process,
  );
  return exportsObject;
}

function loadPublisherService(eventApi) {
  const source = fs.readFileSync(path.join(__dirname, "..", "services", "publisherService.ts"), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;
  const exportsObject = {};
  new Function("require", "exports", "process", compiled)(
    (name) => {
      if (name === "@react-native-async-storage/async-storage") {
        return {
          __esModule: true,
          default: {
            getItem: async () => null,
            setItem: async () => {},
          },
        };
      }
      if (name === "@/services/eventApi") return eventApi;
      if (name === "@/services/eventAnalyticsService") return { fetchEventAnalytics: async () => ({}) };
      if (name === "@/services/profileService") return { USE_PROFILE_API: false };
      if (name === "@/utils/apiClient") return { api };
      throw new Error(`Unexpected dependency: ${name}`);
    },
    exportsObject,
    process,
  );
  return exportsObject;
}

beforeEach(() => {
  calls.length = 0;
  api.get = async (url) => {
    calls.push({ method: "GET", url });
    throw new Error(`Unexpected GET ${url}`);
  };
  api.postForm = async (url, body) => {
    calls.push({ method: "POST", url, body });
    return record();
  };
  api.patch = async (url, body) => {
    calls.push({ method: "PATCH", url, body });
    return record({ title: body.title, status: body.status ?? "published" });
  };
  api.delete = async (url) => { calls.push({ method: "DELETE", url }); };
  api.patchForm = async (url, body) => {
    calls.push({ method: "PATCH_FORM", url, body });
    return record();
  };
  global.FormData = FakeFormData;
  global.fetch = async () => ({ ok: true, blob: async () => ({ type: "image/jpeg" }) });
});

test("API event records map into the existing app event shape", () => {
  const { mapApiEvent } = loadEventApi();
  const event = mapApiEvent(record());

  assert.equal(event.id, "event-1");
  assert.equal(event.ownerId, "poster-1");
  assert.equal(event.category, "Music");
  assert.equal(event.date, "2026-12-10");
  assert.equal(event.price, 5000);
  assert.equal(event.image, "https://cdn.eventis.rw/event.jpg");
  assert.equal(event.organizer, "Event organiser");
  assert.equal(event.instructions[0], "Bring an ID");
});

test("published events are loaded using the backend's paginated response envelope", async () => {
  const { listApiEvents } = loadEventApi();
  api.get = async (url) => {
    calls.push({ method: "GET", url });
    return url.includes("page=1")
      ? { items: [record()], page: 1, limit: 100, total: 101 }
      : { items: [record({ id: "event-2", event_id: "event-2" })], page: 2, limit: 100, total: 101 };
  };

  const events = await listApiEvents();
  assert.deepEqual(calls.map((call) => call.url), [
    "/api/v1/events?page=1&limit=100",
    "/api/v1/events?page=2&limit=100",
  ]);
  assert.equal(events.length, 2);
});

test("organiser events use the owner-only endpoint so paused events remain manageable", async () => {
  const { listApiPublisherEvents } = loadEventApi();
  api.get = async (url) => {
    calls.push({ method: "GET", url });
    return { items: [record(), record({ id: "paused-1", event_id: "paused-1", status: "paused" })], page: 1, limit: 100, total: 2 };
  };

  const events = await listApiPublisherEvents();
  assert.equal(calls[0].url, "/api/v1/events/me/events?page=1&limit=100");
  assert.equal(events[1].status, "paused");
});

test("create uploads the cover and sends the backend's event field names", async () => {
  const { createApiEvent } = loadEventApi();
  const input = {
    organisationId: "123e4567-e89b-42d3-a456-426614174000",
    image: "file:///event-cover.jpg",
    title: "Kigali Music Night",
    description: "Live music",
    category: "Music",
    location: "Kigali Arena",
    date: "2026-12-10",
    time: "18:30",
    capacity: 250,
    isPaid: true,
    price: 5000,
    websiteUrl: "https://tickets.eventis.rw",
  };

  await createApiEvent(input);
  const call = calls[0];
  assert.equal(call.method, "POST");
  assert.equal(call.url, "/api/v1/events");
  assert.equal(call.body.parts.get("organisation_id").value, "123e4567-e89b-42d3-a456-426614174000");
  assert.equal(call.body.parts.has("city"), false);
  assert.equal(call.body.parts.get("start_date").value, "2026-12-10");
  assert.equal(call.body.parts.get("is_paid").value, "true");
  assert.equal(call.body.parts.get("price_minor").value, "5000");
  assert.equal(call.body.parts.get("booking_url").value, "https://tickets.eventis.rw");
  assert.equal(call.body.parts.get("status").value, "published");
  assert.equal(call.body.parts.get("cover_image").filename, "event-cover.jpg");
});

test("paid entry without a ticket price sends the ticket link and clears the price", async () => {
  const { createApiEvent, updateApiEvent, mapApiEvent } = loadEventApi();
  const input = {
    image: "file:///event-cover.jpg",
    title: "Kigali Music Night",
    description: "Live music",
    category: "Music",
    location: "Kigali Arena",
    date: "2026-12-10",
    time: "18:30",
    capacity: 0,
    isPaid: true,
    price: 0,
    websiteUrl: " https://tickets.example.rw/night ",
  };

  await createApiEvent(input);
  assert.equal(calls[0].body.parts.get("is_paid").value, "true");
  assert.equal(calls[0].body.parts.has("price_minor"), false, "a new event simply omits an unset price");
  assert.equal(calls[0].body.parts.get("booking_url").value, "https://tickets.example.rw/night");

  await updateApiEvent("event-1", { ...input, image: "https://cdn.eventis.rw/event.jpg" });
  assert.equal(calls[1].body.price_minor, null);
  assert.equal(calls[1].body.booking_url, "https://tickets.example.rw/night");

  const mapped = mapApiEvent({ ...record(), is_paid: true, price_minor: null, booking_url: "https://tickets.example.rw/night" });
  assert.equal(mapped.isPaid, true);
  assert.equal(mapped.price, 0);
  assert.equal(mapped.organizerWebsite, "https://tickets.example.rw/night");
});

test("event writes preserve location coordinates and validated organisation metadata", async () => {
  const { createApiEvent, updateApiEvent } = loadEventApi();
  const organisationId = "123e4567-e89b-42d3-a456-426614174000";
  const input = {
    organisationId,
    image: "file:///event-cover.jpg",
    title: "Kigali Music Night",
    description: "Live music",
    category: "Music",
    location: "Kigali Arena, Kigali",
    latitude: -1.94,
    longitude: 30.06,
    radiusMeters: 500,
    date: "2026-12-10",
    time: "18:30",
    capacity: 250,
    isPaid: false,
    price: 0,
  };

  await createApiEvent(input);
  const form = calls[0].body.parts;
  assert.equal(form.get("latitude").value, "-1.94");
  assert.equal(form.get("longitude").value, "30.06");
  assert.equal(form.get("radius_meters").value, "500");
  assert.equal(form.get("city").value, "Kigali");
  assert.equal(form.get("organisation_id").value, organisationId);

  await updateApiEvent("event-1", { ...input, image: "https://cdn.eventis.rw/event.jpg" });
  assert.equal(calls[1].body.latitude, -1.94);
  assert.equal(calls[1].body.longitude, 30.06);
  assert.equal(calls[1].body.radius_meters, 500);
  assert.equal(calls[1].body.city, "Kigali");
  assert.equal(calls[1].body.organisation_id, organisationId);
});

test("updates use PATCH and omit unsupported image/status fields when unchanged", async () => {
  const { updateApiEvent } = loadEventApi();
  const input = {
    image: "https://cdn.eventis.rw/event.jpg",
    title: "Updated Music Night",
    description: "New details",
    category: "Music",
    location: "Kigali Arena",
    date: "2026-12-11",
    time: "19:00",
    capacity: 300,
    isPaid: false,
    price: 0,
  };

  await updateApiEvent("event/1", input);
  const call = calls[0];
  assert.equal(call.method, "PATCH");
  assert.equal(call.url, "/api/v1/events/event%2F1");
  assert.equal(call.body.start_date, "2026-12-11");
  assert.equal(call.body.is_paid, false);
  assert.equal("status" in call.body, false);
  assert.equal("image" in call.body, false);
});

test("create and update serialize optional endTime and endDate fields cleanly", async () => {
  const { createApiEvent, updateApiEvent } = loadEventApi();
  const input = {
    image: "file:///event-cover.jpg",
    title: "Kigali Late Night",
    description: "Music until sunrise",
    category: "Music",
    location: "Kigali Arena",
    date: "2026-12-10",
    time: "21:00",
    endDate: "2026-12-11",
    endTime: "03:00",
    capacity: 250,
    isPaid: false,
    price: 0,
  };

  await createApiEvent(input);
  assert.equal(calls[0].body.parts.get("end_date").value, "2026-12-11");
  assert.equal(calls[0].body.parts.get("end_time").value, "03:00");

  await updateApiEvent("event-1", {
    ...input,
    image: "https://cdn.eventis.rw/event.jpg",
    endDate: "",
    endTime: "",
  });
  assert.equal(calls[1].body.end_date, null);
  assert.equal(calls[1].body.end_time, null);
});

test("publisher create and update use backend event routes by default", async () => {
  const eventApi = loadEventApi();
  const publisherService = loadPublisherService(eventApi);
  // Publishing rejects past dates, so this must stay ahead of today
  const date = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
  const input = {
    image: "file:///event-cover.jpg",
    title: "Kigali Music Night",
    description: "Live music",
    category: "Music",
    location: "Kigali Arena",
    date,
    time: "18:30",
    capacity: 250,
    isPaid: false,
    price: 0,
  };

  const created = await publisherService.createPublisherEvent("poster-1", "Aline", input);
  assert.equal(calls[0].url, "/api/v1/events");
  assert.equal(created.ownerId, "poster-1");
  assert.equal(created.organizer, "Aline");

  const updated = await publisherService.updatePublisherEvent("poster-1", "event-1", {
    ...input,
    image: "https://cdn.eventis.rw/event.jpg",
    title: "Updated Music Night",
  });
  assert.equal(calls[1].method, "PATCH");
  assert.equal(calls[1].url, "/api/v1/events/event-1");
  assert.equal(updated.title, "Updated Music Night");
});

test("publisher detail reads only return events owned by the active user", async () => {
  const eventApi = loadEventApi();
  const publisherService = loadPublisherService(eventApi);
  api.get = async (url) => {
    calls.push({ method: "GET", url });
    return record();
  };

  const owned = await publisherService.fetchPublisherEvent("poster-1", "event-1");
  const notOwned = await publisherService.fetchPublisherEvent("poster-2", "event-1");
  assert.equal(owned.id, "event-1");
  assert.equal(notOwned, undefined);
  assert.equal(calls[0].url, "/api/v1/events/event-1");
});

test("pause and resume PATCH the existing event route with the API status", async () => {
  const eventApi = loadEventApi();
  const publisherService = loadPublisherService(eventApi);

  const paused = await publisherService.setPublisherEventStatus("poster-1", "event-1", "paused");
  assert.equal(calls[0].url, "/api/v1/events/event-1");
  assert.deepEqual(calls[0].body, { status: "paused" });
  assert.equal(paused.status, "paused");

  const resumed = await publisherService.setPublisherEventStatus("poster-1", "event-1", "published");
  assert.deepEqual(calls[1].body, { status: "published" });
  assert.equal(resumed.status, "published");
});

test("delete sends the server event ID to the backend delete endpoint", async () => {
  const publisherService = loadPublisherService(loadEventApi());
  await publisherService.deletePublisherEvent("poster-1", "event-1");
  assert.deepEqual(calls[0], { method: "DELETE", url: "/api/v1/events/event-1" });
});

test("event cards use the server's public organiser name after reload and publishing", () => {
  const { mapApiEvent } = loadEventApi();
  assert.equal(mapApiEvent(record({ organizer_name: "Kigali Arts Collective" })).organizer, "Kigali Arts Collective");
  assert.equal(mapApiEvent(record({ organizer_name: "New organiser name" }), "Old cached name").organizer, "New organiser name");
  assert.equal(mapApiEvent(record(), "Chosen organiser").organizer, "Chosen organiser");
});

test("Home reads one page and carries the viewer's interactions into the feed", async () => {
  const interactions = { liked: true, likeCount: 3, commentCount: 2 };
  const urls = [];
  api.get = async url => {
    urls.push(new URL(url, "http://fixture"));
    return { items: [record({ interactions })], limit: 12, total: 1000 };
  };
  const { fetchHomeEventPage } = loadEventApi();
  const first = await fetchHomeEventPage(1, "Music", "2026-11-25");
  assert.equal(urls.length, 1);
  assert.deepEqual(Object.fromEntries(urls[0].searchParams), {
    page: "1", limit: "12", category: "Music", activeSince: "2026-11-25",
  });
  assert.deepEqual(first.items[0].interactions, interactions);
  assert.equal(first.nextPage, 2);
  const last = await fetchHomeEventPage(84, "All", "2026-11-25");
  assert.equal(last.nextPage, undefined);
  assert.equal(urls[1].searchParams.has("category"), false);
  await fetchHomeEventPage(1, "Community", "2026-11-25");
  assert.equal(urls[2].searchParams.has("category"), false);
  assert.equal(urls[2].searchParams.get("excludeCategories"), "Music,Sports,Business,Food,Tech,Art,Nightlife");
});
