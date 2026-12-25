const $ = (id) => document.getElementById(id),
  dialog = document.querySelector("dialog"),
  aside = document.querySelector("aside");
const icon = (name) =>
  '<svg aria-hidden="true" class="icon"><use href="/icons.svg#' +
  name +
  '"/></svg>';
const esc = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
for (let el of document.querySelectorAll("[data-icon]"))
  el.insertAdjacentHTML("afterbegin", icon(el.dataset.icon));
let token = localStorage.token,
  state,
  busy = false,
  voice = false,
  tracking,
  controller,
  timer;
const defaults = { city: "Bengaluru", diet: "veg", allergens: [], budget: 500 };
function notify(message) {
  $("toast").hidden = false;
  $("toast").textContent = message;
  clearTimeout(timer);
  timer = setTimeout(() => ($("toast").hidden = true), 4000);
}
window.onunhandledrejection = (e) => notify(e.reason.message);
async function api(path, body, signal) {
  let response = await fetch("/api/" + path, {
    method: body ? "POST" : "GET",
    body: body ? JSON.stringify(body) : undefined,
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    signal,
  });
  if (!response.ok) {
    if (response.status === 401 && path !== "login") {
      localStorage.removeItem("token");
      localStorage.removeItem("signed");
      location.reload();
    }
    throw Error((await response.json()).error);
  }
  return ["events", "chat"].includes(path) ? response : response.json();
}
async function consume(response, receive) {
  let buffer = "";
  for await (let chunk of response.body.pipeThrough(new TextDecoderStream())) {
    let lines = (buffer + chunk).split("\n\n");
    buffer = lines.pop();
    for (let line of lines)
      if (line.startsWith("data: ")) receive(JSON.parse(line.slice(6)));
  }
}
function bubble(text, mine = false) {
  $("welcome").hidden = true;
  const box = document.createElement("div");
  box.className = "bubble" + (mine ? " mine" : "");
  box.textContent = text;
  $("thread").append(box);
  bottom();
  return box;
}
function bottom() {
  $("scroll").scrollTop = $("scroll").scrollHeight;
}
function choices(list) {
  let row = document.createElement("div");
  row.className = "choices";
  for (let text of list) {
    let b = document.createElement("button");
    b.textContent = text;
    b.onclick = () => send(text);
    row.append(b);
  }
  $("thread").append(row);
  bottom();
}
async function send(text) {
  if (busy || !text.trim()) return;
  busy = true;
  $("send").disabled = true;
  $("prompt").value = "";
  aside.classList.remove("open");
  document.querySelectorAll(".choices").forEach((x) => x.remove());
  bubble(text, true);
  let answer = bubble("Thinking…"),
    started = false;
  try {
    await consume(await api("chat", { text }), (event) => {
      if (event.tool) {
        let trace = document.createElement("div");
        trace.className = "trace";
        trace.textContent =
          "✓  " + event.tool.replaceAll("_", " ") + "  ·  " + event.summary;
        answer.before(trace);
      }
      if (event.delta) {
        if (!started) answer.textContent = "";
        started = true;
        answer.textContent += event.delta;
        bottom();
      }
      if (event.done) {
        answer.textContent = event.done.message;
        choices(event.done.choices);
        if (voice)
          speechSynthesis.speak(
            new SpeechSynthesisUtterance(event.done.message),
          );
      }
    });
    await refresh();
  } catch (e) {
    answer.textContent = e.message;
  } finally {
    busy = false;
    $("send").disabled = false;
    bottom();
  }
}
$("composer").onsubmit = (e) => {
  e.preventDefault();
  send($("prompt").value);
};
$("reset").onclick = async () => {
  if (busy) return;
  await api("reset", {});
  $("thread").replaceChildren();
  $("welcome").hidden = false;
  $("prompt").value = "";
  $("prompt").focus();
};
$("mobile").onclick = () => aside.classList.add("open");
$("closeCart").onclick = () => aside.classList.remove("open");
$("close").onclick = () => dialog.close();
$("sound").innerHTML = icon("volume-x");
$("sound").onclick = () => {
  if (!window.speechSynthesis)
    return notify("Speech unavailable in this browser");
  voice = !voice;
  speechSynthesis.cancel();
  $("sound").innerHTML = icon(voice ? "volume-2" : "volume-x");
  notify("Spoken replies " + (voice ? "on" : "off"));
};
$("mic").onclick = () => {
  let Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Rec)
    return notify("Use a browser with speech recognition, such as Chrome.");
  let rec = new Rec();
  rec.lang = "en-IN";
  rec.onresult = (e) => {
    $("prompt").value = e.results[0][0].transcript;
    $("prompt").focus();
  };
  rec.onstart = () => ($("mic").style.color = "red");
  rec.onend = () => ($("mic").style.color = "");
  rec.onerror = (e) => notify("Microphone error · " + e.error);
  rec.start();
};
function show(title, html) {
  $("title").textContent = title;
  $("panel").innerHTML = html;
  dialog.showModal();
}
$("past").onclick = async () => {
  await refresh();
  show(
    "Your orders",
    state.orders
      .map(
        (o) =>
          '<div class="line"><b>' +
          esc(o.restaurant) +
          "</b>" +
          esc(o.items.map((d) => d.quantity + " × " + d.name).join(", ")) +
          " · ₹" +
          o.total +
          "<small>" +
          o.status.replaceAll("_", " ") +
          " · " +
          new Date(o.created_at).toLocaleString() +
          "</small><small>" +
          esc(o.address) +
          "</small></div>",
      )
      .join("") || "<p>No orders yet. Your first meal will appear here.</p>",
  );
};
function preferences() {
  let p = state.profile;
  show(
    "Delivery & preferences",
    '<form id="settings"><label>City<select name="city">' +
      ["Bengaluru", "Mumbai", "Delhi", "Pune", "Chennai", "Hyderabad"]
        .map((c) => "<option>" + c + "</option>")
        .join("") +
      '</select></label><label>Address<input required name="address" maxlength="200" value="' +
      esc(p.address) +
      '"></label><label>Diet<select name="diet"><option value="veg">Vegetarian</option><option value="jain">Jain</option><option value="nonveg">Non-vegetarian</option><option value="eggetarian">Eggetarian</option></select></label><label>Allergies, comma separated<input name="allergens" placeholder="peanut, dairy, soy" value="' +
      esc(p.allergens.join(", ")) +
      '"></label><label>Budget in ₹<input type="number" min="1" name="budget" required value="' +
      p.budget +
      '"></label><button type="button" id="locate">Use my location for ETA</button><small id="coords"></small><small>Saving clears the current cart. ETA uses the city centre unless location is enabled.</small><button class="primary">Save preferences</button><p id="issue"></p></form>',
  );
  let form = $("settings"),
    point = p.lat != null ? { lat: p.lat, lng: p.lng } : {};
  form.elements.city.value = p.city;
  form.elements.diet.value = p.diet;
  function coords() {
    $("coords").textContent =
      point.lat != null ? "Using device coordinates" : "Using city centre";
  }
  coords();
  form.elements.city.onchange = () => {
    point = {};
    coords();
  };
  $("locate").onclick = () =>
    navigator.geolocation.getCurrentPosition(
      ({ coords: c }) => {
        point = { lat: c.latitude, lng: c.longitude };
        coords();
      },
      () => ($("issue").textContent = "Location access unavailable."),
    );
  form.onsubmit = async (e) => {
    e.preventDefault();
    let x = Object.fromEntries(new FormData(form));
    try {
      await api("profile", {
        ...x,
        ...point,
        budget: Number(x.budget),
        allergens: x.allergens
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean),
      });
      dialog.close();
      await $("reset").onclick();
      await refresh();
    } catch (e) {
      $("issue").textContent = e.message;
    }
  };
}
$("city").onclick = preferences;
function login(signup = false) {
  show(
    signup ? "Create an account" : "Welcome back",
    '<form id="auth"><label>Email<input type="email" name="email" required></label><label>Password<input type="password" name="password" minlength="8" required placeholder="At least 8 characters"></label><small>' +
      (signup
        ? "Your preferences will carry over. Your guest cart stays separate."
        : "Sign in to restore your saved orders and cart.") +
      '</small><button class="primary">' +
      (signup ? "Create account" : "Sign in") +
      '</button><button type="button" id="switch">' +
      (signup ? "Sign in instead" : "Create an account") +
      '</button><p id="issue"></p></form>',
  );
  $("switch").onclick = () => login(!signup);
  $("auth").onsubmit = async (e) => {
    e.preventDefault();
    try {
      let x = await api(signup ? "signup" : "login", {
        ...Object.fromEntries(new FormData(e.target)),
        profile: state.profile,
      });
      localStorage.token = x.token;
      localStorage.signed = "yes";
      location.reload();
    } catch (e) {
      $("issue").textContent = e.message;
    }
  };
}
$("account").onclick = () => {
  if (!localStorage.signed) return login();
  show(
    "Your account",
    '<button id="edit">Delivery & preferences</button><button id="out">Sign out</button>',
  );
  $("edit").onclick = preferences;
  $("out").onclick = async () => {
    await api("logout", {});
    localStorage.removeItem("signed");
    localStorage.removeItem("token");
    location.reload();
  };
};
async function monitor(o) {
  if (tracking === o.order_id) return;
  controller?.abort();
  controller = new AbortController();
  tracking = o.order_id;
  let previous = o.status;
  while (
    tracking === o.order_id &&
    !["CANCELLED", "DELIVERED"].includes(previous)
  ) {
    try {
      await consume(await api("events", null, controller.signal), (x) => {
        if (x.order_id !== o.order_id || x.status === previous) return;
        previous = x.status;
        bubble(o.restaurant + " · " + x.status.replaceAll("_", " "));
        refresh();
      });
    } catch {
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
}
async function refresh() {
  state = await api("state");
  const { profile: p, cart: c, orders } = state;
  $("city").innerHTML = icon("map-pin") + p.city + icon("chevron-down");
  $("account").innerHTML =
    icon("user-round") + (localStorage.signed ? "Account" : "Sign in");
  const n = c.items.reduce((s, d) => s + d.quantity, 0);
  $("mobile").innerHTML = icon("shopping-bag") + n;
  $("count").textContent = n + " item" + (n === 1 ? "" : "s");
  $("prefs").innerHTML =
    '<button id="editPrefs">Food preferences ' +
    icon("settings-2") +
    '</button><div class="row">' +
    [
      {
        veg: "Vegetarian",
        jain: "Jain",
        nonveg: "Non-veg",
        eggetarian: "Eggetarian",
      }[p.diet],
      "₹" + p.budget + " budget",
      ...p.allergens.map((x) => "No " + x),
    ]
      .map((x) => '<span class="chip">' + esc(x) + "</span>")
      .join("") +
    "</div>";
  $("editPrefs").onclick = preferences;
  const latest = orders[0],
    active = latest && !["CANCELLED", "DELIVERED"].includes(latest.status);
  $("cart").innerHTML = !n
    ? active
      ? '<div class="empty"><h3>' +
        esc(latest.restaurant) +
        "</h3><p>" +
        latest.status.replaceAll("_", " ") +
        '</p><button class="primary" id="track">Track order</button></div>'
      : '<div class="empty"><img src="bag.svg" alt=""><h3>Your cart is empty</h3><p>Chat with Genie to find a meal. Your picks will show up here.</p></div>'
    : "<b>" +
      esc(c.restaurant) +
      "</b><small>" +
      icon("clock-3") +
      c.eta_minutes +
      " min</small>" +
      c.items
        .map(
          (d) =>
            '<div class="line">' +
            esc(d.name) +
            "<small>Spice " +
            d.spice_level +
            "/5 · " +
            d.veg_type +
            " · " +
            esc(d.allergens.join(", ") || "No listed allergens") +
            '</small><div class="row"><button data-id="' +
            d.id +
            '" data-n="' +
            (d.quantity - 1) +
            '" aria-label="Decrease">' +
            icon("minus") +
            "</button>" +
            d.quantity +
            '<button data-id="' +
            d.id +
            '" data-n="' +
            (d.quantity + 1) +
            '" aria-label="Increase">' +
            icon("plus") +
            '</button><span class="grow"></span>₹' +
            d.price * d.quantity +
            "</div></div>",
        )
        .join("") +
      '<div class="row total">Total<span class="grow"></span>₹' +
      c.total +
      "</div>" +
      (c.over_budget
        ? '<p class="warning">Above your ₹' + p.budget + " budget</p>"
        : "") +
      '<button id="preview" class="primary">Review order</button><button id="clear">Clear cart</button>';
  if (n) {
    $("preview").onclick = () => send("Preview order");
    $("clear").onclick = () => send("Clear cart");
    for (let b of $("cart").querySelectorAll("[data-id]"))
      b.onclick = async () => {
        if (busy) return;
        await api("tools/add_to_cart", {
          action: "set",
          dish_id: b.dataset.id,
          quantity: Number(b.dataset.n),
        });
        await refresh();
        document.querySelectorAll(".choices").forEach((x) => x.remove());
        bubble("Cart updated. Review it again before placing your order.");
        choices(["Preview order"]);
      };
  }
  if ($("track")) $("track").onclick = () => send("Track order");
  if (active) monitor(latest);
  const ideas = [
    [
      "spice",
      "#fff0eb",
      "Something spicy",
      "Under ₹300",
      "Something spicy under ₹300",
    ],
    [
      "bowl",
      "#fff5d9",
      "Comfort food",
      "A mild, filling meal",
      "Something mild for dinner",
    ],
    [
      "clock",
      "#e6f6e9",
      "In a hurry",
      "Within 30 minutes",
      "Something quick within 30 minutes",
    ],
    [
      "sweet",
      "#ffecf4",
      orders.length ? "My usual" : "Sweet tooth",
      orders.length ? "Repeat a past order" : "Dessert under ₹150",
      orders.length ? "My usual" : "A dessert under ₹150",
    ],
  ];
  $("suggestions").replaceChildren();
  for (let [id, color, title, desc, text] of ideas) {
    let b = document.createElement("button");
    b.innerHTML =
      '<svg class="art" style="background:' +
      color +
      '"><use href="/food.svg#' +
      id +
      '"/></svg><span>' +
      title +
      "<small>" +
      desc +
      "</small></span>" +
      icon("arrow-up-right");
    b.onclick = () => send(text);
    $("suggestions").append(b);
  }
}
if (!token)
  token = localStorage.token = (await api("eval/token", defaults)).token;
await refresh();
