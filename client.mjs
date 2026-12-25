export const base = process.env.BASE_URL || "http://127.0.0.1:8787";
export async function api(path, body, token) {
  let r = await fetch(base + "/api/" + path, {
    method: body ? "POST" : "GET",
    headers: {
      "content-type": "application/json",
      authorization: "Bearer " + token,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!r.ok) throw Error(await r.text());
  if (path === "chat")
    return (await r.text())
      .trim()
      .split(/\n\n/)
      .map((x) => JSON.parse(x.slice(6)));
  return r.json();
}
