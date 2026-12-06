import apiClient from "./api";
export type User = {
  id?: number;
  username: string;
  email: string;
  role: string;
  is_active: boolean;
  created_at?: string;
  full_name?: string | null;
  phone?: string | null;
  customer_account_id?: number | null;
  last_login_at?: string | null;
  is_superuser?: boolean;
};
export type DeviceLoginChallenge = {
  requires_device_confirmation: true;
  challenge_token: string;
  device: {
    device_name?: string | null;
    browser?: string | null;
    last_seen_at?: string | null;
  };
};

export type LoginResult = AuthResponse | DeviceLoginChallenge;

export function isDeviceLoginChallenge(
  result: LoginResult,
): result is DeviceLoginChallenge {
  return "requires_device_confirmation" in result &&
    result.requires_device_confirmation === true;
}

export type AuthResponse = {
  access_token: string;
  token_type: string;
  user: User;
};
const TOKEN_KEYS = ["accessToken", "access_token"] as const;

function hasStoredToken(storage: Storage): boolean {
  return TOKEN_KEYS.some((key) => !!storage.getItem(key)?.trim());
}

function getAuthStorage(): Storage {
  return hasStoredToken(sessionStorage) ? sessionStorage : localStorage;
}

export function getAccessToken(): string | null {
  for (const storage of [sessionStorage, localStorage]) {
    for (const key of TOKEN_KEYS) {
      const token = storage.getItem(key)?.trim();
      if (token) return token;
    }
  }

  return null;
}

export function clearAuthSession() {
  for (const storage of [localStorage, sessionStorage]) {
    TOKEN_KEYS.forEach((key) => storage.removeItem(key));
    storage.removeItem("currentUser");
  }
}
export const authService = {
async login(
  email: string,
  password: string,
  rememberMe = false,
): Promise<LoginResult> {
  let response: LoginResult;

  try {
    response = await apiClient.post<LoginResult>("/api/auth/login", {
      email,
      password,
      remember_me: rememberMe,
    });
  } catch (error: any) {
    const data = error?.response?.data;
    if (
      error?.response?.status === 409 &&
      data?.requires_device_confirmation === true &&
      typeof data?.challenge_token === "string" &&
      data?.device
    ) {
      return data as DeviceLoginChallenge;
    }
    throw error;
  }

  if (isDeviceLoginChallenge(response)) {
    return response;
  }

  this.storeAuthResponse(response, rememberMe);
  return response;
},

storeAuthResponse(response: AuthResponse, rememberMe = false): void {
  clearAuthSession();

  const storage = rememberMe ? localStorage : sessionStorage;
  storage.setItem("accessToken", response.access_token);
  storage.setItem("access_token", response.access_token);
  storage.setItem("currentUser", JSON.stringify(response.user));
},

async confirmDeviceLogin(
  challengeToken: string,
  password: string,
  rememberMe = false,
): Promise<AuthResponse> {
  const response = await apiClient.post<AuthResponse>(
    "/api/auth/login/device/confirm",
    {
      challenge_token: challengeToken,
      password,
    },
  );

  this.storeAuthResponse(response, rememberMe);
  return response;
},

async cancelDeviceLogin(challengeToken: string): Promise<void> {
  await apiClient.post("/api/auth/login/device/cancel", {
    challenge_token: challengeToken,
  });
},

  async me(): Promise<User> {
    const user = await apiClient.get<User>("/api/auth/me");
    getAuthStorage().setItem("currentUser", JSON.stringify(user));
    return user;
  },  async register(userData: {
    username: string;
    email: string;
    password: string;
    phone?: string;
  }): Promise<AuthResponse> {
    await apiClient.post<User>("/api/auth/register", userData);
    const result = await this.login(userData.email, userData.password);
    if (isDeviceLoginChallenge(result)) {
      throw new Error("Registration completed, but sign-in requires device confirmation.");
    }
    return result;
  },
  async forgotPassword(email: string): Promise<any> {
    return apiClient.post("/api/auth/forgot-password", { email });
  },
  isAuthenticated(): boolean {
    return !!getAccessToken() && !!this.getCurrentUser();
  },
getCurrentUser(): User | null {
  const storage = getAuthStorage();
  const storedUser = storage.getItem("currentUser");

  if (!storedUser) return null;

  try {
    return JSON.parse(storedUser) as User;
  } catch {
    storage.removeItem("currentUser");
    return null;
  }
},  async logout() {
    try {
      if (getAccessToken()) await apiClient.post("/api/auth/logout");
    } catch {
      // Local logout must complete even when the API cannot revoke the session.
    } finally {
      clearAuthSession();
    }
  },
};
