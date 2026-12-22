const API_URL = process.env.NEXT_PUBLIC_API_URL;

let refreshPromise = null;

async function refreshSession() {
  if (!refreshPromise) {
    refreshPromise = fetch(`${API_URL}/auth/refresh`, {
      method: "POST",
      credentials: "include",
      cache: "no-store"
    })
      .then((response) => response.ok)
      .finally(() => {
        refreshPromise = null;
      });
  }

  return refreshPromise;
}

async function profileRequest(options = {}) {
  if (!API_URL) {
    throw new Error("Backend API is not configured.");
  }

  const request = () =>
    fetch(`${API_URL}/users/profile`, {
      ...options,

      credentials: "include",
      cache: "no-store",

      headers: {
        "Content-Type": "application/json",
        ...options.headers
      }
    });

  let response = await request();

  if (response.status === 401) {
    const refreshed = await refreshSession();

    if (refreshed) {
      response = await request();
    }
  }

  const result = await response.json().catch(() => null);

  if (!response.ok || !result?.success) {
    throw new Error(
      result?.message || "Unable to process your profile request."
    );
  }

  return result;
}

export const getProfile = () => {
  return profileRequest({
    method: "GET"
  });
};

export const updateProfile = (data) => {
  return profileRequest({
    method: "PUT",
    body: JSON.stringify(data)
  });
};