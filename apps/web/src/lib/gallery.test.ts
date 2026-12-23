import { expect, test } from "bun:test";
import type { Collection } from "@u1f4f7/core/collection";
import type { Photo } from "@u1f4f7/core/photo";
import { Gallery } from "./gallery.ts";

const collection = (slug: string, status: Collection["status"]) =>
  ({ id: slug, slug, status }) as Collection;
const photo = (id: string, status: Photo["status"]) =>
  ({ id, status }) as Photo;

function gallery(collections: Collection[], featuredId?: string) {
  return new Gallery(
    { list: async () => collections, getFeaturedId: async () => featuredId },
    {
      listInCollection: async () => [
        photo("a", "processing"),
        photo("b", "ready"),
      ],
      getCover: async () => undefined,
    },
  );
}

const draft = collection("draft", "draft");
const street = collection("street", "published");
const sea = collection("sea", "published");

test("drafts can't be found", async () => {
  const site = gallery([draft, street]);
  expect(await site.find("draft")).toBeUndefined();
  expect(await site.find("street")).toBe(street);
});

test("the menu lists published collections, except the one on the home page", async () => {
  const listed = async (featuredId?: string) =>
    (await gallery([draft, street, sea], featuredId).links()).map(
      (link) => link.collection,
    );
  expect(await listed("sea")).toEqual([street]);
  expect(await listed()).toEqual([sea]);
});

test("home is the featured collection, or else the first published", async () => {
  expect(await gallery([draft, street, sea], "sea").home()).toBe(sea);
  expect(await gallery([draft, street, sea]).home()).toBe(street);
  expect(await gallery([draft]).home()).toBeUndefined();
});

test("photos that aren't ready are left out", async () => {
  const shown = await gallery([street]).photosIn(street);
  expect(shown.map(({ id }) => id)).toEqual(["b"]);
});
