import { io, Socket } from 'socket.io-client';

export interface OnlineUserInfo {
  username: string;
  key: string;
  name?: string | null;
  isAdmin?: boolean;
  isVip?: boolean;
  vipLevel?: string | null;
  avatar?: string | null;
  connectedAt: string;
  connections: number;
  currentGame?: string | null;
}

export interface RealtimeSyncStatus {
  backendUrl: string;
  socketConnected: boolean;
  hasToken: boolean;
  lastSyncAt: string | null;
  lastSyncError: string | null;
  socketError: string | null;
}

export interface AdminPingSummary {
  pingId: string;
  requestedAt: string;
  latencyMs: number;
  pingedDevices: number;
  connectedSockets: number;
  recoveredAccounts: number;
  mergedOrders: number;
  pendingVipOrdersCount: number;
  totalUsers: number;
  inProgress: boolean;
}

export interface ServerBackupSnapshotInfo {
  filename: string;
  createdAt: string;
  sizeBytes: number;
  accountCount: number;
}

let socket: Socket | null = null;
let currentOnlineCount = 1;
let currentOnlineUsersList: OnlineUserInfo[] = [];
// Bearer token stored strictly in JS runtime memory (never in localStorage/sessionStorage)
let authToken: string | null = null;
let lastActivityGame: string | null = null;
let socketConnected = false;
let lastSyncAt: string | null = null;
let lastSyncError: string | null = null;
let socketError: string | null = null;

export const USERS_STORAGE_KEY = 'gameland_users_db_v1';
const ACTIVE_SESSION_STORAGE_KEY = 'gameland_active_session_v1';
export const CLOUD_RUN_BACKEND_URL = 'https://ais-dev-3rkm6fobgoyytw6ll5xdqk-409276822889.us-east5.run.app';

export const BACKEND_URL = (((import.meta as any).env?.VITE_API_URL) || '').replace(/\/$/, '');

export function getEffectiveBackendUrl(): string {
  if (BACKEND_URL) return BACKEND_URL;
  if (typeof window === 'undefined') return '';
  const hostname = window.location.hostname;
  if (hostname.endsWith('github.io') || window.location.protocol === 'file:') {
    return CLOUD_RUN_BACKEND_URL;
  }
  return window.location.origin;
}

function notifyRealtimeStatus() {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent('gameland_realtime_status_update', {
      detail: getRealtimeSyncStatus(),
    })
  );
}

export function getRealtimeSyncStatus(): RealtimeSyncStatus {
  return {
    backendUrl: getEffectiveBackendUrl(),
    socketConnected,
    hasToken: Boolean(authToken),
    lastSyncAt,
    lastSyncError,
    socketError,
  };
}

function safeReadStorageJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as T) : fallback;
  } catch {
    return fallback;
  }
}

async function safeParseJsonResponse(res: Response): Promise<{ ok: boolean; status: number; data: any }> {
  const text = await res.text();
  let data: any = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = {
        success: false,
        error: `Server returned an unexpected response (HTTP ${res.status}).`,
      };
    }
  } else {
    data = { success: res.ok };
  }
  if (res.status === 403 && data?.banned === true && typeof window !== 'undefined') {
    try {
      localStorage.removeItem(ACTIVE_SESSION_STORAGE_KEY);
      clearAuthToken();
      window.dispatchEvent(
        new CustomEvent('gameland_session_banned', {
          detail: {
            banReason: data?.banReason || null,
            bannedUntil: data?.bannedUntil || null,
            message:
              data?.error ||
              '⛔ Your account has been banned or suspended by an administrator.',
          },
        })
      );
    } catch {
      // ignore storage errors
    }
  }
  return { ok: res.ok, status: res.status, data };
}

export function setAuthToken(token: string | null) {
  authToken = token || null;
  lastSyncError = null;
  socketError = null;
  notifyRealtimeStatus();
  refreshSocketAuth();
}

export function getAuthToken(): string | null {
  return authToken;
}

export function clearAuthToken() {
  authToken = null;
  currentOnlineUsersList = [];
  lastActivityGame = null;
  lastSyncError = null;
  notifyRealtimeStatus();
  refreshSocketAuth();
}

export function getAuthHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(extra || {}),
  };
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }
  return headers;
}

export function refreshSocketAuth() {
  if (!socket) return;
  try {
    socket.disconnect();
    socket.connect();
  } catch {
    // Ignore socket refresh errors when standby
  }
}

if (typeof window !== 'undefined') {
  const targetServer = getEffectiveBackendUrl();
  try {
    socket = io(targetServer, {
      transports: ['websocket', 'polling'],
      autoConnect: true,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1500,
      reconnectionDelayMax: 10000,
      timeout: 10000,
      auth: (cb) => cb({ token: authToken }),
    });

    socket.on('connect', () => {
      socketConnected = true;
      socketError = null;
      if (authToken && lastActivityGame !== null) {
        socket?.emit('user:activity', { currentGame: lastActivityGame });
      }
      notifyRealtimeStatus();
      console.log('⚡ Connected to Gameland Real-Time Backend:', targetServer);
    });

    socket.on('disconnect', () => {
      socketConnected = false;
      notifyRealtimeStatus();
    });

    socket.on('connect_error', (err) => {
      socketConnected = false;
      socketError = err?.message || 'Unable to reach live backend socket.';
      notifyRealtimeStatus();
      console.warn('ℹ️ Backend Socket connection standby:', err.message || err);
    });

    socket.on('users:count', (data: { count: number }) => {
      if (data && typeof data.count === 'number') {
        currentOnlineCount = data.count;
        window.dispatchEvent(new CustomEvent('gameland_online_users_update', { detail: data.count }));
      }
    });

    // Admin-only real-time online users list
    socket.on('users:online_updated', (list: OnlineUserInfo[]) => {
      if (Array.isArray(list)) {
        currentOnlineUsersList = list;
        lastSyncAt = new Date().toISOString();
        lastSyncError = null;
        notifyRealtimeStatus();
        window.dispatchEvent(new CustomEvent('gameland_online_users_list_update', { detail: list }));
      }
    });

    // Admin-only full directory updates from server (sanitized, no password hashes)
    socket.on('users:synced_all', (serverUsers: Record<string, any>) => {
      if (serverUsers && typeof serverUsers === 'object') {
        try {
          const existing = safeReadStorageJson<Record<string, any>>(USERS_STORAGE_KEY, {});
          const merged: Record<string, any> = { ...existing };

          Object.entries(serverUsers).forEach(([key, rec]) => {
            const lowerKey = key.toLowerCase();
            if (rec && typeof rec === 'object') {
              merged[lowerKey] = {
                ...(merged[lowerKey] || {}),
                ...rec,
                username: (rec as any).username || (merged[lowerKey] && merged[lowerKey].username) || key,
              };
            }
          });

          localStorage.setItem(USERS_STORAGE_KEY, JSON.stringify(merged));
          lastSyncAt = new Date().toISOString();
          lastSyncError = null;
          notifyRealtimeStatus();
          window.dispatchEvent(new CustomEvent('gameland_users_updated', { detail: merged }));
        } catch (e) {
          console.error('Failed to merge server synced users', e);
        }
      }
    });

    // Real-time coin updates from backend
    socket.on('user:coins_updated', (data: { username: string; points: number; operation: string; amount: number; reason?: string }) => {
      if (data && data.username) {
        try {
          const lowerKey = data.username.toLowerCase();
          const existing = safeReadStorageJson<Record<string, any>>(USERS_STORAGE_KEY, {});
          if (existing[lowerKey]) {
            existing[lowerKey].points = data.points;
            localStorage.setItem(USERS_STORAGE_KEY, JSON.stringify(existing));
          }

          const session = safeReadStorageJson<Record<string, any> | null>(ACTIVE_SESSION_STORAGE_KEY, null);
          if (session && session.username && session.username.toLowerCase() === lowerKey) {
            session.points = data.points;
            localStorage.setItem(ACTIVE_SESSION_STORAGE_KEY, JSON.stringify(session));
            window.dispatchEvent(new CustomEvent('gameland_session_coins_updated', { detail: data }));
          }

          window.dispatchEvent(new CustomEvent('gameland_coins_updated', { detail: data }));
          window.dispatchEvent(new CustomEvent('gameland_users_updated', { detail: existing }));
        } catch (err) {
          console.error('Error handling user:coins_updated socket event', err);
        }
      }
    });

    // Real-time VIP updates from backend
    socket.on('user:vip_updated', (data: { username: string; isVip: boolean; vipLevel?: string; vipGrantedAt?: string }) => {
      if (data && data.username) {
        try {
          const lowerKey = data.username.toLowerCase();
          const existing = safeReadStorageJson<Record<string, any>>(USERS_STORAGE_KEY, {});
          if (existing[lowerKey]) {
            existing[lowerKey].isVip = data.isVip;
            existing[lowerKey].vipLevel = data.vipLevel;
            existing[lowerKey].vipGrantedAt = data.vipGrantedAt;
            localStorage.setItem(USERS_STORAGE_KEY, JSON.stringify(existing));
          }

          const session = safeReadStorageJson<Record<string, any> | null>(ACTIVE_SESSION_STORAGE_KEY, null);
          if (session && session.username && session.username.toLowerCase() === lowerKey) {
            session.isVip = data.isVip;
            session.vipLevel = data.vipLevel;
            session.vipGrantedAt = data.vipGrantedAt;
            localStorage.setItem(ACTIVE_SESSION_STORAGE_KEY, JSON.stringify(session));
            window.dispatchEvent(new CustomEvent('gameland_session_vip_updated', { detail: data }));
          }

          window.dispatchEvent(new CustomEvent('gameland_vip_updated', { detail: data }));
          window.dispatchEvent(new CustomEvent('gameland_users_updated', { detail: existing }));
        } catch (err) {
          console.error('Error handling user:vip_updated socket event', err);
        }
      }
    });

    // Mass coins bonus from admin
    socket.on('users:mass_coins_granted', (data: { amount: number; note?: string }) => {
      window.dispatchEvent(new CustomEvent('gameland_mass_coins_granted', { detail: data }));
    });

    // Real-time ban / timed suspension eviction from server
    socket.on('user:banned', (data: {
      username?: string;
      isBanned?: boolean;
      banReason?: string | null;
      bannedAt?: string | null;
      bannedUntil?: string | null;
      bannedBy?: string | null;
      message?: string;
    }) => {
      try {
        const targetKey = data?.username?.toLowerCase();
        if (targetKey) {
          const existing = safeReadStorageJson<Record<string, any>>(USERS_STORAGE_KEY, {});
          if (existing[targetKey]) {
            existing[targetKey].isBanned = true;
            existing[targetKey].banReason = data.banReason || undefined;
            existing[targetKey].bannedAt = data.bannedAt || undefined;
            existing[targetKey].bannedUntil = data.bannedUntil || undefined;
            existing[targetKey].bannedBy = data.bannedBy || undefined;
            localStorage.setItem(USERS_STORAGE_KEY, JSON.stringify(existing));
          }
        }

        const session = safeReadStorageJson<Record<string, any> | null>(ACTIVE_SESSION_STORAGE_KEY, null);
        if (!targetKey || (session && session.username && session.username.toLowerCase() === targetKey)) {
          localStorage.removeItem(ACTIVE_SESSION_STORAGE_KEY);
          clearAuthToken();
          window.dispatchEvent(
            new CustomEvent('gameland_session_banned', {
              detail: {
                username: data?.username || session?.username,
                banReason: data?.banReason || null,
                bannedUntil: data?.bannedUntil || null,
                message:
                  data?.message ||
                  '⛔ Your account has been banned or suspended by an administrator.',
              },
            })
          );
        }
      } catch (err) {
        console.error('Error handling user:banned socket event', err);
      }
    });

    // Global Ping broadcast from Admin Panel — check in and upload any locally saved accounts/orders
    socket.on('admin:ping_sync', (data: { pingId?: string }) => {
      void recoverLocalAccountsToServer(data?.pingId);
    });

    // Live Ping progress updates for Admin Panel
    socket.on('admin:ping_progress', (data: {
      pingId: string;
      requestedAt: string;
      pingedDevices: number;
      connectedSockets: number;
      recoveredAccounts: number;
      mergedOrders: number;
    }) => {
      if (data && data.pingId) {
        window.dispatchEvent(new CustomEvent('gameland_admin_ping_progress', { detail: data }));
      }
    });
  } catch (err) {
    console.warn('Socket initialization standby:', err);
  }
}

export function emitSocketUserJoin(username: string) {
  if (socket && socket.connected && authToken) {
    socket.emit('user:join', { username });
  }
}

export function emitSocketUserActivity(currentGame: string | null) {
  lastActivityGame = currentGame;
  if (socket && socket.connected && authToken) {
    socket.emit('user:activity', { currentGame });
  }
}

export function getSocketOnlineUserCount(): number {
  return currentOnlineCount;
}

export function getSocketOnlineUsersList(): OnlineUserInfo[] {
  return currentOnlineUsersList;
}

export async function fetchOnlineUsersFromServer(): Promise<OnlineUserInfo[] | null> {
  if (typeof window === 'undefined') return null;
  if (!authToken) {
    lastSyncError = 'Live session token missing after page refresh. Reconnect to sync.';
    notifyRealtimeStatus();
    return null;
  }
  const backend = getEffectiveBackendUrl();
  try {
    const res = await fetch(`${backend}/api/users/online`, {
      headers: getAuthHeaders(),
    });
    const parsed = await safeParseJsonResponse(res);
    if (parsed.ok && parsed.data && Array.isArray(parsed.data.onlineUsers)) {
      currentOnlineUsersList = parsed.data.onlineUsers;
      lastSyncAt = new Date().toISOString();
      lastSyncError = null;
      notifyRealtimeStatus();
      window.dispatchEvent(new CustomEvent('gameland_online_users_list_update', { detail: parsed.data.onlineUsers }));
      return parsed.data.onlineUsers;
    }
    lastSyncError = parsed.data?.error || `Failed to fetch online users (HTTP ${parsed.status}).`;
    notifyRealtimeStatus();
  } catch (err: any) {
    lastSyncError = err?.message || 'Unable to reach backend server for online users.';
    notifyRealtimeStatus();
  }
  return null;
}

// Admin-only HTTP sync (never sends unauthenticated Socket.IO broadcasts)
export function emitSocketUsersSync(users: Record<string, any>) {
  if (typeof window === 'undefined' || !authToken) return;
  const backend = getEffectiveBackendUrl();
  if (!backend) return;

  // Strip any passwordHash fields before syncing admin edits
  const sanitized: Record<string, any> = {};
  Object.entries(users).forEach(([key, rec]) => {
    if (rec && typeof rec === 'object') {
      const { passwordHash: _ph, password: _pw, ...safe } = rec as Record<string, any>;
      sanitized[key] = safe;
    }
  });

  fetch(`${backend}/api/users/sync`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({ users: sanitized }),
  })
    .then(async (res) => {
      const parsed = await safeParseJsonResponse(res);
      if (!parsed.ok) {
        lastSyncError = parsed.data?.error || `Sync failed (HTTP ${parsed.status}).`;
        notifyRealtimeStatus();
      } else {
        lastSyncAt = new Date().toISOString();
        lastSyncError = null;
        notifyRealtimeStatus();
      }
    })
    .catch((err) => {
      lastSyncError = err?.message || 'Network error while syncing edits to server.';
      notifyRealtimeStatus();
    });
}

export async function fetchServerUsersSync(): Promise<Record<string, any> | null> {
  if (typeof window === 'undefined') return null;
  if (!authToken) {
    lastSyncError = 'Live session token missing after page refresh. Reconnect to sync.';
    notifyRealtimeStatus();
    return null;
  }
  const backend = getEffectiveBackendUrl();
  try {
    const res = await fetch(`${backend}/api/users`, {
      headers: getAuthHeaders(),
    });
    const parsed = await safeParseJsonResponse(res);
    if (parsed.ok && parsed.data && typeof parsed.data === 'object') {
      const existing = safeReadStorageJson<Record<string, any>>(USERS_STORAGE_KEY, {});
      const merged: Record<string, any> = { ...existing };

      Object.entries(parsed.data).forEach(([key, rec]) => {
        const lowerKey = key.toLowerCase();
        if (rec && typeof rec === 'object') {
          merged[lowerKey] = {
            ...(merged[lowerKey] || {}),
            ...(rec as any),
            username: (rec as any).username || (merged[lowerKey] && merged[lowerKey].username) || key,
          };
        }
      });

      localStorage.setItem(USERS_STORAGE_KEY, JSON.stringify(merged));
      lastSyncAt = new Date().toISOString();
      lastSyncError = null;
      notifyRealtimeStatus();
      window.dispatchEvent(new CustomEvent('gameland_users_updated', { detail: merged }));
      return merged;
    }
    lastSyncError = parsed.data?.error || `Server sync failed (HTTP ${parsed.status}).`;
    notifyRealtimeStatus();
  } catch (err: any) {
    lastSyncError = err?.message || 'Unable to reach backend server to sync user accounts.';
    notifyRealtimeStatus();
  }
  return null;
}

export async function claimTestPassOnServer(): Promise<{
  success: boolean;
  user?: any;
  token?: string;
  error?: string;
}> {
  if (typeof window === 'undefined') return { success: false, error: 'No browser context' };
  const backend = getEffectiveBackendUrl();
  try {
    const res = await fetch(`${backend}/api/auth/claim-test-pass`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    const parsed = await safeParseJsonResponse(res);
    return parsed.data;
  } catch {
    return { success: false, error: 'Unable to reach the GameLand server. Please check your connection and try again.' };
  }
}

export async function registerUserOnServer(payload: {
  username: string;
  password: string;
  name?: string;
  email?: string;
}): Promise<{ success: boolean; user?: any; token?: string; error?: string; status?: number }> {
  if (typeof window === 'undefined') return { success: false, error: 'No browser context' };
  const backend = getEffectiveBackendUrl();
  try {
    const res = await fetch(`${backend}/api/users/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const parsed = await safeParseJsonResponse(res);
    return { ...(parsed.data || {}), status: parsed.status };
  } catch {
    return {
      success: false,
      error: `Unable to reach the GameLand server (${backend || 'backend'}). Please check your internet connection or verify the server is running.`,
    };
  }
}

export async function updatePasswordOnServer(
  username: string,
  password: string
): Promise<{ success: boolean; error?: string }> {
  if (typeof window === 'undefined' || !authToken) return { success: false, error: 'Reconnect required before changing passwords.' };
  const backend = getEffectiveBackendUrl();
  try {
    const res = await fetch(`${backend}/api/users/${encodeURIComponent(username.toLowerCase())}/password`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ password }),
    });
    const parsed = await safeParseJsonResponse(res);
    return parsed.data;
  } catch (err: any) {
    return { success: false, error: err?.message || 'Unable to reach server.' };
  }
}

export async function toggleAdminRoleOnServer(
  username: string,
  isAdmin: boolean
): Promise<{ success: boolean; isAdmin?: boolean; error?: string }> {
  if (typeof window === 'undefined' || !authToken) return { success: false, error: 'Reconnect required before changing roles.' };
  const backend = getEffectiveBackendUrl();
  try {
    const res = await fetch(`${backend}/api/users/${encodeURIComponent(username.toLowerCase())}/admin-role`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ isAdmin }),
    });
    const parsed = await safeParseJsonResponse(res);
    return parsed.data;
  } catch (err: any) {
    return { success: false, error: err?.message || 'Unable to reach server.' };
  }
}

// Authoritative Coin Operations
export async function cloudRunUpdateCoins(
  username: string,
  amount: number,
  operation: 'add' | 'deduct' | 'set' = 'add',
  reason?: string
): Promise<{ success: boolean; points?: number; error?: string }> {
  if (typeof window === 'undefined' || !authToken) return { success: false, error: 'Not authenticated' };
  const backend = getEffectiveBackendUrl();
  try {
    const res = await fetch(`${backend}/api/users/${encodeURIComponent(username.toLowerCase())}/coins`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ amount, operation, reason }),
    });
    const parsed = await safeParseJsonResponse(res);
    return parsed.data;
  } catch (err: any) {
    console.warn('Coin update standby:', err.message || err);
    return { success: false, error: err.message || 'Network error' };
  }
}

// Authoritative VIP Operations
export async function cloudRunUpdateVip(
  username: string,
  isVip: boolean,
  vipLevel?: string
): Promise<{ success: boolean; user?: any; error?: string }> {
  if (typeof window === 'undefined' || !authToken) return { success: false, error: 'Not authenticated' };
  const backend = getEffectiveBackendUrl();
  try {
    const res = await fetch(`${backend}/api/users/${encodeURIComponent(username.toLowerCase())}/vip`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ isVip, vipLevel, vipGrantedAt: new Date().toISOString() }),
    });
    const parsed = await safeParseJsonResponse(res);
    return parsed.data;
  } catch (err: any) {
    console.warn('VIP update standby:', err.message || err);
    return { success: false, error: err.message || 'Network error' };
  }
}

// Authoritative Mass Coins Airdrop
export async function cloudRunMassCoins(
  amount: number,
  note?: string
): Promise<{ success: boolean; count?: number; error?: string }> {
  if (typeof window === 'undefined' || !authToken) return { success: false, error: 'Not authenticated' };
  const backend = getEffectiveBackendUrl();
  try {
    const res = await fetch(`${backend}/api/users/mass-coins`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ amount, note }),
    });
    const parsed = await safeParseJsonResponse(res);
    return parsed.data;
  } catch (err: any) {
    console.warn('Mass coins standby:', err.message || err);
    return { success: false, error: err.message || 'Network error' };
  }
}

// Authoritative Promote All VIP
export async function cloudRunPromoteAllVip(
  vipLevel: string = 'Gold'
): Promise<{ success: boolean; count?: number; error?: string }> {
  if (typeof window === 'undefined' || !authToken) return { success: false, error: 'Not authenticated' };
  const backend = getEffectiveBackendUrl();
  try {
    const res = await fetch(`${backend}/api/users/promote-all-vip`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ vipLevel }),
    });
    const parsed = await safeParseJsonResponse(res);
    return parsed.data;
  } catch (err: any) {
    console.warn('Mass VIP standby:', err.message || err);
    return { success: false, error: err.message || 'Network error' };
  }
}

export async function banUserOnServer(
  username: string,
  options: { reason?: string; permanent?: boolean; durationHours?: number }
): Promise<{ success: boolean; user?: any; error?: string }> {
  if (typeof window === 'undefined' || !authToken) return { success: false, error: 'Reconnect required before banning users.' };
  const backend = getEffectiveBackendUrl();
  try {
    const res = await fetch(`${backend}/api/users/${encodeURIComponent(username.toLowerCase())}/ban`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(options),
    });
    const parsed = await safeParseJsonResponse(res);
    return parsed.data;
  } catch (err: any) {
    return { success: false, error: err?.message || 'Unable to reach server.' };
  }
}

export async function unbanUserOnServer(
  username: string
): Promise<{ success: boolean; user?: any; error?: string }> {
  if (typeof window === 'undefined' || !authToken) return { success: false, error: 'Reconnect required before unbanning users.' };
  const backend = getEffectiveBackendUrl();
  try {
    const res = await fetch(`${backend}/api/users/${encodeURIComponent(username.toLowerCase())}/unban`, {
      method: 'POST',
      headers: getAuthHeaders(),
    });
    const parsed = await safeParseJsonResponse(res);
    return parsed.data;
  } catch (err: any) {
    return { success: false, error: err?.message || 'Unable to reach server.' };
  }
}

let recoveryInFlight: Promise<{ success: boolean; recoveredAccounts: number; mergedOrders: number }> | null = null;

export async function recoverLocalAccountsToServer(
  pingId?: string
): Promise<{ success: boolean; recoveredAccounts: number; mergedOrders: number }> {
  if (typeof window === 'undefined') {
    return { success: false, recoveredAccounts: 0, mergedOrders: 0 };
  }
  if (recoveryInFlight && !pingId) {
    return recoveryInFlight;
  }

  const run = async (): Promise<{ success: boolean; recoveredAccounts: number; mergedOrders: number }> => {
    try {
      const rawUsers = localStorage.getItem(USERS_STORAGE_KEY);
      const parsedUsers = rawUsers ? JSON.parse(rawUsers) : {};
      const sessionRaw = localStorage.getItem(ACTIVE_SESSION_STORAGE_KEY);
      const activeSession = sessionRaw ? JSON.parse(sessionRaw) : null;
      const activeKey = typeof activeSession?.username === 'string' ? activeSession.username.toLowerCase() : '';

      const candidates: Record<string, any>[] = [];
      if (parsedUsers && typeof parsedUsers === 'object') {
        Object.entries(parsedUsers).forEach(([key, rec]: [string, any]) => {
          if (!rec || typeof rec !== 'object') return;
          const lowerKey = key.toLowerCase();
          if (lowerKey === 'pebblesthepenguinishaany83') return;

          const hasLocalHash = typeof rec.passwordHash === 'string' && rec.passwordHash.startsWith('enc_sha256:');
          const isAuthSessionOrder =
            Boolean(authToken) &&
            activeKey === lowerKey &&
            (Boolean(rec.pendingVipPass) || (Array.isArray(rec.purchasedItemIds) && rec.purchasedItemIds.length > 0));

          if (hasLocalHash || isAuthSessionOrder) {
            candidates.push({
              username: rec.username || key,
              name: rec.name,
              email: rec.email,
              passwordHash: hasLocalHash ? rec.passwordHash : undefined,
              createdAt: rec.createdAt,
              lastLogin: rec.lastLogin,
              points: rec.points,
              avatar: rec.avatar,
              purchasedItemIds: rec.purchasedItemIds,
              pendingVipPass: rec.pendingVipPass,
            });
          }
        });
      }

      if (candidates.length === 0) {
        if (pingId && socket && socket.connected) {
          socket.emit('client:ping_ack', { pingId, recoveredAccounts: 0, mergedOrders: 0 });
        }
        return { success: true, recoveredAccounts: 0, mergedOrders: 0 };
      }

      const backend = getEffectiveBackendUrl();
      if (!backend) {
        return { success: false, recoveredAccounts: 0, mergedOrders: 0 };
      }

      const res = await fetch(`${backend}/api/users/recover-local`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ accounts: candidates.slice(0, 50), pingId }),
      });
      const parsed = await safeParseJsonResponse(res);
      const recoveredAccounts = Number(parsed.data?.recoveredAccounts) || 0;
      const mergedOrders = Number(parsed.data?.mergedOrders) || 0;

      if (pingId && socket && socket.connected) {
        socket.emit('client:ping_ack', { pingId, recoveredAccounts, mergedOrders });
      }

      return {
        success: parsed.ok,
        recoveredAccounts,
        mergedOrders,
      };
    } catch {
      if (pingId && socket && socket.connected) {
        socket.emit('client:ping_ack', { pingId, recoveredAccounts: 0, mergedOrders: 0 });
      }
      return { success: false, recoveredAccounts: 0, mergedOrders: 0 };
    }
  };

  const promise = run();
  if (!pingId) {
    recoveryInFlight = promise.finally(() => {
      recoveryInFlight = null;
    });
    return recoveryInFlight;
  }
  return promise;
}

export async function triggerAdminPingSync(): Promise<{
  success: boolean;
  summary?: AdminPingSummary;
  error?: string;
}> {
  if (typeof window === 'undefined' || !authToken) {
    lastSyncError = 'Reconnect required before running Ping & Sync.';
    notifyRealtimeStatus();
    return { success: false, error: lastSyncError };
  }
  const backend = getEffectiveBackendUrl();
  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  try {
    const res = await fetch(`${backend}/api/admin/ping`, {
      method: 'POST',
      headers: getAuthHeaders(),
    });
    const latencyMs = Math.max(
      1,
      Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt)
    );
    const parsed = await safeParseJsonResponse(res);
    if (!parsed.ok || !parsed.data?.success) {
      lastSyncError = parsed.data?.error || `Admin Ping failed (HTTP ${parsed.status}).`;
      notifyRealtimeStatus();
      return { success: false, error: lastSyncError };
    }

    if (parsed.data.users && typeof parsed.data.users === 'object') {
      const existing = safeReadStorageJson<Record<string, any>>(USERS_STORAGE_KEY, {});
      const merged: Record<string, any> = { ...existing };
      Object.entries(parsed.data.users).forEach(([key, rec]) => {
        const lowerKey = key.toLowerCase();
        if (rec && typeof rec === 'object') {
          merged[lowerKey] = {
            ...(merged[lowerKey] || {}),
            ...(rec as any),
            username: (rec as any).username || merged[lowerKey]?.username || key,
          };
        }
      });
      localStorage.setItem(USERS_STORAGE_KEY, JSON.stringify(merged));
      window.dispatchEvent(new CustomEvent('gameland_users_updated', { detail: merged }));
    }

    if (Array.isArray(parsed.data.onlineUsers)) {
      currentOnlineUsersList = parsed.data.onlineUsers;
      window.dispatchEvent(new CustomEvent('gameland_online_users_list_update', { detail: parsed.data.onlineUsers }));
    }

    lastSyncAt = new Date().toISOString();
    lastSyncError = null;
    notifyRealtimeStatus();

    return {
      success: true,
      summary: {
        pingId: parsed.data.pingId,
        requestedAt: parsed.data.requestedAt || lastSyncAt,
        latencyMs,
        pingedDevices: 0,
        connectedSockets: Number(parsed.data.connectedSockets) || 0,
        recoveredAccounts: 0,
        mergedOrders: 0,
        pendingVipOrdersCount: Number(parsed.data.pendingVipOrdersCount) || 0,
        totalUsers: Number(parsed.data.totalUsers) || 0,
        inProgress: true,
      },
    };
  } catch (err: any) {
    lastSyncError = err?.message || 'Unable to reach backend server during Ping.';
    notifyRealtimeStatus();
    return { success: false, error: lastSyncError };
  }
}

export async function submitOrderToServer(payload: {
  purchasedItemId?: string;
  pendingVipPass?: any;
  activeProfileFrame?: string;
  unlockedTitles?: string[];
  mysteryGifts?: any[];
  snacksInventory?: Record<string, number>;
}): Promise<{ success: boolean; user?: any; error?: string }> {
  if (typeof window === 'undefined' || !authToken) {
    return { success: false, error: 'Not authenticated' };
  }
  const backend = getEffectiveBackendUrl();
  try {
    const res = await fetch(`${backend}/api/users/orders`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(payload),
    });
    const parsed = await safeParseJsonResponse(res);
    return parsed.data;
  } catch (err: any) {
    return { success: false, error: err?.message || 'Network error while saving order.' };
  }
}

export async function resolveVipOrderOnServer(
  username: string,
  action: 'approve' | 'reject'
): Promise<{ success: boolean; user?: any; error?: string }> {
  if (typeof window === 'undefined' || !authToken) {
    return { success: false, error: 'Reconnect required before resolving orders.' };
  }
  const backend = getEffectiveBackendUrl();
  try {
    const res = await fetch(`${backend}/api/users/${encodeURIComponent(username.toLowerCase())}/vip-order/resolve`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ action }),
    });
    const parsed = await safeParseJsonResponse(res);
    return parsed.data;
  } catch (err: any) {
    return { success: false, error: err?.message || 'Network error while resolving VIP order.' };
  }
}

export async function cancelVipOrderOnServer(): Promise<{ success: boolean; user?: any; error?: string }> {
  if (typeof window === 'undefined' || !authToken) {
    return { success: false, error: 'Not authenticated' };
  }
  const backend = getEffectiveBackendUrl();
  try {
    const res = await fetch(`${backend}/api/users/vip-order/cancel`, {
      method: 'POST',
      headers: getAuthHeaders(),
    });
    const parsed = await safeParseJsonResponse(res);
    return parsed.data;
  } catch (err: any) {
    return { success: false, error: err?.message || 'Network error while cancelling VIP order.' };
  }
}

function triggerJsonFileDownload(filename: string, rawJson: string) {
  const blob = new Blob([rawJson], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export async function downloadServerRegistryBackup(): Promise<{
  success: boolean;
  filename?: string;
  accountCount?: number;
  error?: string;
}> {
  if (typeof window === 'undefined' || !authToken) {
    return {
      success: false,
      error: 'Admin server connection required. Reconnect your Admin account first.',
    };
  }
  const backend = getEffectiveBackendUrl();
  if (!backend) {
    return { success: false, error: 'Backend server URL is not configured.' };
  }
  try {
    const res = await fetch(`${backend}/api/admin/server-users-backup`, {
      method: 'GET',
      headers: getAuthHeaders(),
    });
    const text = await res.text();
    let parsed: any = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = null;
    }

    if (!res.ok) {
      return {
        success: false,
        error:
          parsed?.error ||
          `Server backup download failed (HTTP ${res.status}). Ensure your Admin session is active.`,
      };
    }

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {
        success: false,
        error: 'Server returned an unexpected backup format.',
      };
    }

    const accountCount = Object.keys(parsed).length;
    const filename = 'users_registry_data.json';
    triggerJsonFileDownload(filename, JSON.stringify(parsed, null, 2));
    return { success: true, filename, accountCount };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Network error while downloading server registry backup.',
    };
  }
}

export async function fetchServerBackupSnapshots(): Promise<{
  success: boolean;
  snapshots?: ServerBackupSnapshotInfo[];
  intervalHours?: number;
  maxSnapshots?: number;
  error?: string;
}> {
  if (typeof window === 'undefined' || !authToken) {
    return { success: false, error: 'Admin server connection required.' };
  }
  const backend = getEffectiveBackendUrl();
  if (!backend) {
    return { success: false, error: 'Backend server URL is not configured.' };
  }
  try {
    const res = await fetch(`${backend}/api/admin/backups`, {
      method: 'GET',
      headers: getAuthHeaders(),
    });
    const parsed = await safeParseJsonResponse(res);
    if (!parsed.ok || !parsed.data?.success) {
      return {
        success: false,
        error: parsed.data?.error || `Failed to load server snapshots (HTTP ${parsed.status}).`,
      };
    }
    return {
      success: true,
      snapshots: Array.isArray(parsed.data.snapshots) ? parsed.data.snapshots : [],
      intervalHours: Number(parsed.data.intervalHours) || 4,
      maxSnapshots: Number(parsed.data.maxSnapshots) || 24,
    };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Unable to load server backup snapshots.' };
  }
}

export async function triggerServerDiskSnapshot(): Promise<{
  success: boolean;
  snapshot?: ServerBackupSnapshotInfo;
  snapshots?: ServerBackupSnapshotInfo[];
  error?: string;
}> {
  if (typeof window === 'undefined' || !authToken) {
    return { success: false, error: 'Admin server connection required.' };
  }
  const backend = getEffectiveBackendUrl();
  if (!backend) {
    return { success: false, error: 'Backend server URL is not configured.' };
  }
  try {
    const res = await fetch(`${backend}/api/admin/backups/snapshot`, {
      method: 'POST',
      headers: getAuthHeaders(),
    });
    const parsed = await safeParseJsonResponse(res);
    if (!parsed.ok || !parsed.data?.success) {
      return {
        success: false,
        error: parsed.data?.error || `Snapshot creation failed (HTTP ${parsed.status}).`,
      };
    }
    return {
      success: true,
      snapshot: parsed.data.snapshot,
      snapshots: Array.isArray(parsed.data.snapshots) ? parsed.data.snapshots : [],
    };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Network error while saving disk snapshot.' };
  }
}

export async function downloadServerDiskSnapshot(filename: string): Promise<{
  success: boolean;
  error?: string;
}> {
  if (typeof window === 'undefined' || !authToken) {
    return { success: false, error: 'Admin server connection required.' };
  }
  const backend = getEffectiveBackendUrl();
  if (!backend) {
    return { success: false, error: 'Backend server URL is not configured.' };
  }
  try {
    const res = await fetch(`${backend}/api/admin/backups/${encodeURIComponent(filename)}`, {
      method: 'GET',
      headers: getAuthHeaders(),
    });
    const text = await res.text();
    let parsed: any = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = null;
    }
    if (!res.ok || !parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {
        success: false,
        error: parsed?.error || `Failed to download snapshot (HTTP ${res.status}).`,
      };
    }
    triggerJsonFileDownload(filename, JSON.stringify(parsed, null, 2));
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Network error while downloading snapshot.' };
  }
}

