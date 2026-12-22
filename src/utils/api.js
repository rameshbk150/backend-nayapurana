const API_URL = process.env.NEXT_PUBLIC_API_URL;

let refreshPromise = null;

async function request(endpoint, options = {}) {
  if (!API_URL) {
    throw new Error("Backend API is not configured.");
  }

  return fetch(`${API_URL}${endpoint}`, {
    ...options,

    credentials: "include",
    cache: "no-store",

    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });
}

function refreshSession() {
  if (!refreshPromise) {
    refreshPromise = request("/auth/refresh", {
      method: "POST",
    })
      .then((response) => response.ok)
      .finally(() => {
        refreshPromise = null;
      });
  }

  return refreshPromise;
}

export async function apiFetch(endpoint, options = {}) {
  let response = await request(endpoint, options);

  const excludedRoutes = [
    "/auth/login",
    "/auth/register",
    "/auth/refresh",
    "/auth/logout",
  ];

  if (
    response.status === 401 &&
    !excludedRoutes.includes(endpoint)
  ) {
    const refreshed = await refreshSession();

    if (refreshed) {
      response = await request(endpoint, options);
    }
  }

  const result = await response.json().catch(() => null);

  if (!response.ok || result?.success === false) {
    throw new Error(
      result?.message || "Unable to complete request."
    );
  }

  return result;
}