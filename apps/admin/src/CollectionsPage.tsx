import { useMutation, useQuery } from "@tanstack/react-query";
import type { FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { useApi } from "./api.tsx";

export function CollectionsPage() {
  const api = useApi();
  const { data, error } = useQuery(api.collections());
  const isFeatured = ({ id }: { id: string }) => id === data?.featuredId;
  // They arrive in alphabetical order. Only the featured one moves, to the top.
  const collections = data?.collections.toSorted(
    (a, b) => Number(isFeatured(b)) - Number(isFeatured(a)),
  );

  return (
    <>
      <h1>Collections</h1>
      <NewCollection />
      {error && <p role="alert">{error.message}</p>}
      {!data && !error && <p role="status">Loading…</p>}
      <ul className="collections">
        {collections?.map(({ id, title, status }) => (
          <li key={id}>
            <Link to={`/collections/${id}`}>{title}</Link>
            {isFeatured({ id }) && <span className="tag">Featured</span>}
            <span className="tag">
              {status === "published" ? "Published" : "Draft"}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

function NewCollection() {
  const api = useApi();
  const create = useMutation({ mutationFn: api.createCollection });
  const navigate = useNavigate();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = new FormData(event.currentTarget).get("title") as string;
    create.mutate(title, {
      onSuccess: ({ id }) => void navigate(`/collections/${id}`),
    });
  }

  return (
    <form className="row" onSubmit={submit}>
      <input
        name="title"
        aria-label="New collection title"
        placeholder="New collection title"
        maxLength={200}
        required
      />
      <button type="submit" disabled={create.isPending}>
        Create collection
      </button>
      {create.error && <p role="alert">{create.error.message}</p>}
    </form>
  );
}
