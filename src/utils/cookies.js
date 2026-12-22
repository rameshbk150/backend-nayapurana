import env from "../config/env.js";

const isProduction = env.NODE_ENV === "production";

const cookieOptions = {
  httpOnly: true,
  secure: isProduction,
  sameSite: "lax",
  path: "/",
};

export const setAuthCookies = (
  res,
  accessToken,
  refreshToken,
  rememberMe,
  expiresAt
) => {
  res.cookie("access_token", accessToken, {
    ...cookieOptions,
    maxAge: 15 * 60 * 1000,
  });

  res.cookie("refresh_token", refreshToken, {
    ...cookieOptions,
    path: "/api/auth",

    ...(rememberMe
      ? {
          maxAge: Math.max(
            0,
            new Date(expiresAt).getTime() - Date.now()
          ),
        }
      : {}),
  });
};

export const clearAuthCookies = (res) => {
  res.clearCookie("access_token", cookieOptions);

  res.clearCookie("refresh_token", {
    ...cookieOptions,
    path: "/api/auth",
  });
};