import {
  emitSocketUsersSync,
  getEffectiveBackendUrl,
  cloudRunUpdateCoins,
  cloudRunUpdateVip,
  cloudRunMassCoins,
  cloudRunPromoteAllVip,
  setAuthToken,
  clearAuthToken,
  getAuthToken,
  claimTestPassOnServer,
  registerUserOnServer,
  updatePasswordOnServer,
  toggleAdminRoleOnServer,
  banUserOnServer,
  unbanUserOnServer,
  fetchServerUsersSync,
  submitOrderToServer,
  resolveVipOrderOnServer,
  cancelVipOrderOnServer,
  recoverLocalAccountsToServer,
} from './socketClient';
import {
  encryptPassword,
  verifyPassword,
} from './security';

export interface MysteryGiftItem {
  id: string;
  milestone: 7 | 14 | 30;
  name: string;
  description: string;
  icon: string;
  category: 'frame' | 'item' | 'title';
  frameClass?: string;
  unlockedAt: string;
}

export interface PendingVipPass {
  id: string;
  name: string;
  vipTier: 'Gold' | 'Platinum' | 'Diamond';
  price: number;
  requestedAt: string;
  status: 'processing' | 'approved' | 'rejected';
}

export interface UserAccount {
  username: string;
  name?: string;
  email?: string;
  createdAt: string;
  lastLogin: string;
  isAdmin?: boolean;
  avatar?: string;
  isTestAccount?: boolean;
  testAccountUsed?: boolean;
  testAccountUsedAt?: string;
  isVip?: boolean;
  vipLevel?: 'Gold' | 'Diamond' | 'Platinum' | 'VIP';
  vipGrantedAt?: string;
  loginStreak?: number;
  lastStreakDate?: string;
  hasPenguinBadge?: boolean;
  mysteryGifts?: MysteryGiftItem[];
  activeProfileFrame?: string;
  unlockedTrophyIds?: string[];
  points?: number;
  purchasedItemIds?: string[];
  unlockedTitles?: string[];
  pendingVipPass?: PendingVipPass;
  snacksInventory?: Record<string, number>;
  penguinHappiness?: number;
  penguinFeedCount?: number;
  isBanned?: boolean;
  banReason?: string;
  bannedAt?: string;
  bannedUntil?: string | null;
  bannedBy?: string;
}

export interface PenguinSnackItem {
  id: string;
  name: string;
  icon: string;
  price: number;
  description: string;
  joyMessage: string;
  hearts: number;
  tag: string;
}

export const PENGUIN_SNACKS: PenguinSnackItem[] = [
  {
    id: 'store-snack-krill',
    name: 'Crispy Arctic Krill 🦐',
    icon: '🦐',
    price: 3,
    description: "Crunchy deep-sea polar krill. Pebbles' go-to everyday snack!",
    joyMessage: "Crunch crunch! Salty and crispy, Pebbles is doing a happy waddle!",
    hearts: 2,
    tag: 'Favorite',
  },
  {
    id: 'store-snack-sardine',
    name: 'Glacier Sardine Skewer 🐟',
    icon: '🐟',
    price: 5,
    description: "Fresh flash-frozen glacier sardine, packed with raw gaming energy!",
    joyMessage: "Gulp! Fresh glacier fish gives Pebbles maximum arcade focus!",
    hearts: 3,
    tag: 'Energy',
  },
  {
    id: 'store-snack-icecream',
    name: 'Polar Pop Ice Cream 🍦',
    icon: '🍦',
    price: 6,
    description: "Chilled blueberry-swirl arctic soft-serve ice cream cone.",
    joyMessage: "Brain freeze! So sweet, icy cool, and refreshing!",
    hearts: 3,
    tag: 'Sweet Treat',
  },
  {
    id: 'store-snack-shrimp',
    name: 'Bioluminescent Shrimp 🦐✨',
    icon: '🦐✨',
    price: 8,
    description: "Glowing neon deep-water shrimp that makes Pebbles sparkle!",
    joyMessage: "Sparkle blast! Pebbles' belly is glowing with magical arctic light!",
    hearts: 4,
    tag: 'Magical',
  },
  {
    id: 'store-snack-snowcone',
    name: 'Rainbow Glacier Snow Cone 🍧',
    icon: '🍧',
    price: 10,
    description: "Shaved polar snow drizzled with five tropical fruit syrups!",
    joyMessage: "YUMMM! An explosion of rainbow flavors! Pebbles is dancing!",
    hearts: 5,
    tag: 'Deluxe',
  },
  {
    id: 'store-snack-crab',
    name: 'Royal King Crab Feast 🦀',
    icon: '🦀',
    price: 15,
    description: "Steaming king crab leg feast fit for an Arctic emperor!",
    joyMessage: "ROYAL BANQUET! Pebbles bows down in ultimate penguin gratitude! 👑",
    hearts: 6,
    tag: 'Feast',
  },
];

const USERS_KEY = 'gameland_users_db_v1';
const SESSION_KEY = 'gameland_active_session_v1';
const MY_ACCOUNTS_KEY = 'gameland_my_saved_accounts_v1';
const DEVICE_USED_TEST_KEY = 'gameland_device_used_test_account_v1';
const PASS_LIMIT_OVERRIDE_KEY = 'gameland_pass_limit_override_v1';
const PASS_LIMIT_MAX_COUNT_KEY = 'gameland_pass_limit_max_count_v1';

export function isPassLimitOverrideActive(): boolean {
  try {
    return localStorage.getItem(PASS_LIMIT_OVERRIDE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setPassLimitOverride(active: boolean): void {
  try {
    localStorage.setItem(PASS_LIMIT_OVERRIDE_KEY, active ? 'true' : 'false');
  } catch (e) {
    console.error('Failed to set pass limit override', e);
  }
}

export function getPassLimitMaxCount(): number {
  try {
    const val = localStorage.getItem(PASS_LIMIT_MAX_COUNT_KEY);
    return val ? parseInt(val, 10) || 1 : 1;
  } catch {
    return 1;
  }
}

export function setPassLimitMaxCount(count: number): void {
  try {
    localStorage.setItem(PASS_LIMIT_MAX_COUNT_KEY, count.toString());
  } catch (e) {
    console.error('Failed to set pass limit max count', e);
  }
}

export function resetSingleAccountPassLock(username: string): boolean {
  const users = getStoredUsers();
  const key = username.toLowerCase();
  if (users[key]) {
    users[key].testAccountUsed = false;
    delete users[key].testAccountUsedAt;
    saveUsers(users);
    return true;
  }
  return false;
}

export function getMySavedAccounts(): UserAccount[] {
  try {
    const raw = localStorage.getItem(MY_ACCOUNTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    // Strip any legacy passwordHash if present in older localStorage entries
    return parsed.map(({ passwordHash: _ph, ...rest }) => rest);
  } catch {
    return [];
  }
}

export function saveToMyAccounts(account: UserAccount) {
  try {
    const { passwordHash: _ph, ...safeAccount } = account as UserAccount & { passwordHash?: string };
    const existing = getMySavedAccounts();
    const updated = [
      safeAccount,
      ...existing.filter((a) => a.username.toLowerCase() !== safeAccount.username.toLowerCase()),
    ];
    localStorage.setItem(MY_ACCOUNTS_KEY, JSON.stringify(updated));
  } catch (e) {
    console.error('Failed to save user account locally', e);
  }
}

const ADMIN_USERNAME = 'Pebblesthepenguinishaany83';

type StoredUserRecord = {
  username?: string;
  passwordHash: string;
  name?: string;
  email?: string;
  createdAt: string;
  lastLogin: string;
  isAdmin?: boolean;
  avatar?: string;
  isTestAccount?: boolean;
  testAccountUsed?: boolean;
  testAccountUsedAt?: string;
  isVip?: boolean;
  vipLevel?: 'Gold' | 'Diamond' | 'Platinum' | 'VIP';
  vipGrantedAt?: string;
  loginStreak?: number;
  lastStreakDate?: string;
  hasPenguinBadge?: boolean;
  mysteryGifts?: MysteryGiftItem[];
  activeProfileFrame?: string;
  unlockedTrophyIds?: string[];
  points?: number;
  purchasedItemIds?: string[];
  unlockedTitles?: string[];
  pendingVipPass?: PendingVipPass;
  snacksInventory?: Record<string, number>;
  penguinHappiness?: number;
  penguinFeedCount?: number;
  isBanned?: boolean;
  banReason?: string;
  bannedAt?: string;
  bannedUntil?: string | null;
  bannedBy?: string;
};

export function isUserBanActive(record?: Partial<UserAccount> | Partial<StoredUserRecord> | null): boolean {
  if (!record || !record.isBanned) return false;
  if (record.username?.toLowerCase() === ADMIN_USERNAME.toLowerCase()) return false;
  if (record.bannedUntil) {
    const exp = Date.parse(record.bannedUntil);
    if (Number.isFinite(exp) && exp <= Date.now()) {
      return false;
    }
  }
  return true;
}

export function formatUserBanNotice(record?: Partial<UserAccount> | Partial<StoredUserRecord> | null): string {
  const reason = record?.banReason?.trim() || 'Violation of GameLand community rules.';
  if (record?.bannedUntil) {
    const exp = new Date(record.bannedUntil);
    const formatted = Number.isFinite(exp.getTime())
      ? exp.toLocaleString('en-US', {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        })
      : String(record.bannedUntil);
    return `⛔ Your account is suspended until ${formatted}. Reason: ${reason}`;
  }
  return `⛔ Your account has been permanently banned. Reason: ${reason}`;
}

const DEFAULT_USERS: Record<string, StoredUserRecord> = {};

export function hasDeviceUsedTestAccount(): boolean {
  if (isPassLimitOverrideActive()) {
    return false;
  }
  try {
    return localStorage.getItem(DEVICE_USED_TEST_KEY) === 'true';
  } catch {
    return false;
  }
}

export function resetDeviceTestAccountFlag(): void {
  try {
    localStorage.removeItem(DEVICE_USED_TEST_KEY);
  } catch (e) {
    console.error('Failed to reset device test account flag', e);
  }
}

export function getStoredUsers(): Record<string, StoredUserRecord> {
  try {
    const raw = localStorage.getItem(USERS_KEY);
    return raw ? JSON.parse(raw) : { ...DEFAULT_USERS };
  } catch {
    return {};
  }
}

export function saveUsers(users: Record<string, StoredUserRecord>) {
  try {
    localStorage.setItem(USERS_KEY, JSON.stringify(users));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('gameland_users_updated', { detail: users }));
      const activeSession = getCurrentSessionUser();
      const isAdminSession = !!(
        activeSession?.isAdmin ||
        activeSession?.username?.toLowerCase() === ADMIN_USERNAME.toLowerCase()
      );
      if (getAuthToken() && isAdminSession) {
        emitSocketUsersSync(users);
      }
    }
  } catch (e) {
    console.error('Failed to save users to localStorage', e);
  }
}

export async function syncUsersWithServer(): Promise<Record<string, StoredUserRecord>> {
  const synced = await fetchServerUsersSync();
  if (synced) {
    return synced as Record<string, StoredUserRecord>;
  }
  return getStoredUsers();
}

export function hasVipAccess(
  user: UserAccount | null | undefined,
  requiredTier: 'Gold' | 'Platinum' | 'Diamond' = 'Gold'
): boolean {
  if (!user) return false;
  if (user.isAdmin || user.username.toLowerCase() === 'pebblesthepenguinishaany83') return true;
  if (!user.isVip) return false;

  const currentLevel = user.vipLevel || 'Gold';
  if (requiredTier === 'Gold') return true;
  if (requiredTier === 'Platinum') return currentLevel === 'Platinum' || currentLevel === 'Diamond';
  if (requiredTier === 'Diamond') return currentLevel === 'Diamond';
  return true;
}

export function getCurrentSessionUser(): UserAccount | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const session: UserAccount = JSON.parse(raw);
    if (!session || !session.username) return null;

    // Cross-check against the authoritative stored users database
    const users = getStoredUsers();
    const lowerKey = session.username.toLowerCase();
    const record = users[lowerKey];
    if (record) {
      if (lowerKey !== ADMIN_USERNAME.toLowerCase() && isUserBanActive(record)) {
        localStorage.removeItem(SESSION_KEY);
        return null;
      }
      if (record.points !== undefined) session.points = record.points;
      if (record.isVip !== undefined) session.isVip = record.isVip;
      if (record.vipLevel !== undefined) session.vipLevel = record.vipLevel;
      if (record.isAdmin !== undefined) session.isAdmin = record.isAdmin || lowerKey === ADMIN_USERNAME.toLowerCase();
      // Keep session updated in localStorage
      localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    }
    return session;
  } catch {
    return null;
  }
}

export function setCurrentSessionUser(user: UserAccount | null) {
  try {
    if (user) {
      localStorage.setItem(SESSION_KEY, JSON.stringify(user));
    } else {
      localStorage.removeItem(SESSION_KEY);
    }
  } catch (e) {
    console.error('Failed to update session state', e);
  }
}

export async function registerAccountAsync(
  usernameInput: string,
  passwordInput: string,
  nameInput?: string,
  emailInput?: string,
  adoptSession: boolean = true
): Promise<{ success: boolean; error?: string; user?: UserAccount }> {
  const username = usernameInput.trim();
  const password = passwordInput.trim();
  const name = nameInput?.trim() || undefined;
  const email = emailInput?.trim() || undefined;

  if (!username || username.length < 3 || username.length > 32) {
    return { success: false, error: 'Username must be between 3 and 32 characters.' };
  }
  if (!/^[a-zA-Z0-9_]+$/.test(username)) {
    return { success: false, error: 'Username can only contain letters, numbers, and underscores.' };
  }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { success: false, error: 'Please enter a valid email address.' };
  }
  if (!password || password.length < 4) {
    return { success: false, error: 'Password must be at least 4 characters long.' };
  }

  const serverRes = await registerUserOnServer({ username, password, name, email });
  if (serverRes.success && serverRes.user) {
    if (adoptSession && serverRes.token) {
      setAuthToken(serverRes.token);
    }
    const users = getStoredUsers();
    const lowerKey = username.toLowerCase();
    users[lowerKey] = {
      ...serverRes.user,
      passwordHash: '',
    };
    localStorage.setItem(USERS_KEY, JSON.stringify(users));
    window.dispatchEvent(new CustomEvent('gameland_users_updated', { detail: users }));

    const newUser: UserAccount = serverRes.user;
    if (adoptSession) {
      setCurrentSessionUser(newUser);
      saveToMyAccounts(newUser);
    }
    return { success: true, user: newUser };
  }

  return {
    success: false,
    error:
      serverRes.error ||
      'Unable to reach the GameLand server to create your account. Please check your connection and try again.',
  };
}

export function registerAccount(
  usernameInput: string,
  passwordInput: string,
  nameInput?: string,
  emailInput?: string,
  adoptSession: boolean = true
): { success: boolean; error?: string; user?: UserAccount } {
  const username = usernameInput.trim();
  const password = passwordInput.trim();
  const name = nameInput?.trim() || undefined;
  const email = emailInput?.trim() || undefined;

  if (!username || username.length < 3) {
    return { success: false, error: 'Username must be at least 3 characters long.' };
  }
  if (!/^[a-zA-Z0-9_]+$/.test(username)) {
    return { success: false, error: 'Username can only contain letters, numbers, and underscores.' };
  }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { success: false, error: 'Please enter a valid email address.' };
  }
  if (!password || password.length < 4) {
    return { success: false, error: 'Password must be at least 4 characters long.' };
  }

  const users = getStoredUsers();
  const lowerKey = username.toLowerCase();

  if (users[lowerKey]) {
    return { success: false, error: 'An account with this username already exists.' };
  }

  const now = new Date().toISOString();
  const encryptedPassword = encryptPassword(password);
  const userRec: StoredUserRecord = {
    username,
    passwordHash: encryptedPassword,
    name,
    email,
    createdAt: now,
    lastLogin: now,
  };
  users[lowerKey] = userRec;
  saveUsers(users);

  const newUser: UserAccount = {
    username,
    name,
    email,
    createdAt: now,
    lastLogin: now,
  };

  if (adoptSession) {
    setCurrentSessionUser(newUser);
    saveToMyAccounts(newUser);
  }
  return { success: true, user: newUser };
}

export function loginAccount(usernameInput: string, passwordInput: string): { success: boolean; error?: string; user?: UserAccount } {
  const username = usernameInput.trim();
  const password = passwordInput.trim();

  if (!username || !password) {
    return { success: false, error: 'Please enter both username and password.' };
  }

  const users = getStoredUsers();
  const lowerKey = username.toLowerCase();
  const record = users[lowerKey];

  if (!record || !record.passwordHash) {
    return { success: false, error: 'Account not found or requires online server verification.' };
  }

  if (!verifyPassword(password, record.passwordHash)) {
    return { success: false, error: 'Incorrect password. Please try again.' };
  }

  if (lowerKey !== ADMIN_USERNAME.toLowerCase() && isUserBanActive(record)) {
    return { success: false, error: formatUserBanNotice(record) };
  }

  if (record.isTestAccount && !isPassLimitOverrideActive()) {
    if (hasDeviceUsedTestAccount()) {
      const active = getCurrentSessionUser();
      if (!active || active.username.toLowerCase() !== lowerKey) {
        return {
          success: false,
          error: 'You have already used your 1-time test account pass on this browser. Test passes are limited to 1 use per user.',
        };
      }
    }

    if (record.testAccountUsed) {
      const active = getCurrentSessionUser();
      if (!active || active.username.toLowerCase() !== lowerKey) {
        return {
          success: false,
          error: 'This single-use test account pass has already been consumed and cannot be reused.',
        };
      }
    }

    record.testAccountUsed = true;
    if (!record.testAccountUsedAt) {
      record.testAccountUsedAt = new Date().toISOString();
    }
    try {
      localStorage.setItem(DEVICE_USED_TEST_KEY, 'true');
    } catch (e) {
      console.error('Failed to set device test pass flag', e);
    }
  }

  const now = new Date().toISOString();
  record.lastLogin = now;
  saveUsers(users);

  const user: UserAccount = {
    username,
    name: record.name,
    email: record.email,
    createdAt: record.createdAt,
    lastLogin: now,
    isAdmin: !!record.isAdmin,
    avatar: record.avatar,
    isTestAccount: record.isTestAccount,
    testAccountUsed: record.testAccountUsed,
    testAccountUsedAt: record.testAccountUsedAt,
    isVip: !!record.isVip,
    vipLevel: record.vipLevel,
    vipGrantedAt: record.vipGrantedAt,
    loginStreak: record.loginStreak || 1,
    lastStreakDate: record.lastStreakDate,
    hasPenguinBadge: record.hasPenguinBadge || (record.loginStreak ? record.loginStreak >= 2 : false),
    mysteryGifts: record.mysteryGifts || [],
    activeProfileFrame: record.activeProfileFrame,
    snacksInventory: record.snacksInventory || {},
    penguinHappiness: record.penguinHappiness ?? 85,
    penguinFeedCount: record.penguinFeedCount ?? 0,
    points: record.points ?? 10,
  };

  setCurrentSessionUser(user);
  saveToMyAccounts(user);
  return { success: true, user };
}

export async function loginAccountAsync(
  usernameInput: string,
  passwordInput: string
): Promise<{ success: boolean; error?: string; user?: UserAccount }> {
  const username = usernameInput.trim();
  const password = passwordInput.trim();

  if (!username || !password) {
    return { success: false, error: 'Please enter both username and password.' };
  }

  const backend = getEffectiveBackendUrl();
  if (!backend) {
    return { success: false, error: 'GameLand server URL is not configured.' };
  }

  try {
    const res = await fetch(`${backend}/api/users/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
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
    }

    if (res.ok && data?.success && data?.user && data?.token) {
      setAuthToken(data.token);
      const key = username.toLowerCase();
      const users = getStoredUsers();
      users[key] = {
        ...(users[key] || {}),
        ...data.user,
        passwordHash: '',
      };
      localStorage.setItem(USERS_KEY, JSON.stringify(users));
      window.dispatchEvent(new CustomEvent('gameland_users_updated', { detail: users }));

      const signedInUser: UserAccount = {
        ...data.user,
        loginStreak: data.user.loginStreak || 1,
        hasPenguinBadge: data.user.hasPenguinBadge || (data.user.loginStreak ? data.user.loginStreak >= 2 : false),
        mysteryGifts: data.user.mysteryGifts || [],
        snacksInventory: data.user.snacksInventory || {},
        penguinHappiness: data.user.penguinHappiness ?? 85,
        penguinFeedCount: data.user.penguinFeedCount ?? 0,
        points: data.user.points ?? 10,
      };
      setCurrentSessionUser(signedInUser);
      saveToMyAccounts(signedInUser);
      return { success: true, user: signedInUser };
    }

    // Seamless fallback recovery for locally registered accounts not yet uploaded to server
    if (res.status === 401) {
      const key = username.toLowerCase();
      const localRec = getStoredUsers()[key];
      if (localRec && localRec.passwordHash && verifyPassword(password, localRec.passwordHash)) {
        const recResult = await recoverLocalAccountsToServer();
        if (recResult.recoveredAccounts > 0) {
          const retryRes = await fetch(`${backend}/api/users/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, password }),
          });
          const retryText = await retryRes.text();
          let retryData: any = null;
          try {
            retryData = retryText ? JSON.parse(retryText) : null;
          } catch {
            retryData = null;
          }
          if (retryRes.ok && retryData?.success && retryData?.user && retryData?.token) {
            setAuthToken(retryData.token);
            const users = getStoredUsers();
            users[key] = {
              ...(users[key] || {}),
              ...retryData.user,
              passwordHash: '',
            };
            localStorage.setItem(USERS_KEY, JSON.stringify(users));
            window.dispatchEvent(new CustomEvent('gameland_users_updated', { detail: users }));
            const signedInUser: UserAccount = {
              ...retryData.user,
              loginStreak: retryData.user.loginStreak || 1,
              hasPenguinBadge: retryData.user.hasPenguinBadge || (retryData.user.loginStreak ? retryData.user.loginStreak >= 2 : false),
              mysteryGifts: retryData.user.mysteryGifts || [],
              snacksInventory: retryData.user.snacksInventory || {},
              penguinHappiness: retryData.user.penguinHappiness ?? 85,
              penguinFeedCount: retryData.user.penguinFeedCount ?? 0,
              points: retryData.user.points ?? 10,
            };
            setCurrentSessionUser(signedInUser);
            saveToMyAccounts(signedInUser);
            return { success: true, user: signedInUser };
          }
        }
      }
    }

    return {
      success: false,
      error: data?.error || `Sign-in failed (HTTP ${res.status}).`,
    };
  } catch {
    return {
      success: false,
      error: 'Unable to reach the GameLand server. Please check your connection and try again.',
    };
  }
}

export function logoutAccount() {
  clearAuthToken();
  setCurrentSessionUser(null);
}

export function getAllUserRecords(): (UserAccount & { passwordHash: string })[] {
  const users = getStoredUsers();
  return Object.entries(users).map(([key, record]) => ({
    username: key === ADMIN_USERNAME.toLowerCase() ? ADMIN_USERNAME : key,
    name: record.name,
    email: record.email,
    createdAt: record.createdAt,
    lastLogin: record.lastLogin,
    isAdmin: record.isAdmin || key === ADMIN_USERNAME.toLowerCase(),
    isVip: record.isVip || key === ADMIN_USERNAME.toLowerCase(),
    vipLevel: record.vipLevel || (key === ADMIN_USERNAME.toLowerCase() ? 'Diamond' : undefined),
    vipGrantedAt: record.vipGrantedAt,
    avatar: record.avatar,
    passwordHash: '',
    isTestAccount: record.isTestAccount,
    testAccountUsed: record.testAccountUsed,
    testAccountUsedAt: record.testAccountUsedAt,
    loginStreak: record.loginStreak || 1,
    lastStreakDate: record.lastStreakDate,
    hasPenguinBadge: record.hasPenguinBadge || (record.loginStreak ? record.loginStreak >= 2 : false),
    mysteryGifts: record.mysteryGifts || [],
    activeProfileFrame: record.activeProfileFrame,
    snacksInventory: record.snacksInventory || {},
    penguinHappiness: record.penguinHappiness ?? 85,
    penguinFeedCount: record.penguinFeedCount ?? 0,
    points: record.points ?? 0,
    isBanned: isUserBanActive({ ...record, username: key }),
    banReason: isUserBanActive({ ...record, username: key }) ? record.banReason : undefined,
    bannedAt: isUserBanActive({ ...record, username: key }) ? record.bannedAt : undefined,
    bannedUntil: isUserBanActive({ ...record, username: key }) ? record.bannedUntil : undefined,
    bannedBy: isUserBanActive({ ...record, username: key }) ? record.bannedBy : undefined,
  }));
}

export function toggleUserVipStatus(username: string, defaultLevel: 'Gold' | 'Diamond' | 'Platinum' | 'VIP' = 'Gold'): boolean {
  const users = getStoredUsers();
  const key = username.toLowerCase();
  if (!users[key]) return false;

  const nextVip = !users[key].isVip;
  users[key].isVip = nextVip;
  if (nextVip) {
    users[key].vipLevel = defaultLevel;
    users[key].vipGrantedAt = new Date().toISOString();
  } else {
    delete users[key].vipLevel;
    delete users[key].vipGrantedAt;
  }
  saveUsers(users);

  // Sync VIP change directly to dedicated GameLand backend
  cloudRunUpdateVip(key, nextVip, nextVip ? defaultLevel : undefined);

  const session = getCurrentSessionUser();
  if (session && session.username.toLowerCase() === key) {
    const updatedSession: UserAccount = {
      ...session,
      isVip: nextVip,
      vipLevel: nextVip ? defaultLevel : undefined,
      vipGrantedAt: nextVip ? new Date().toISOString() : undefined,
    };
    setCurrentSessionUser(updatedSession);
  }
  return true;
}

export function setUserVipLevel(username: string, level: 'Gold' | 'Diamond' | 'Platinum' | 'VIP'): boolean {
  const users = getStoredUsers();
  const key = username.toLowerCase();
  if (!users[key]) return false;

  users[key].isVip = true;
  users[key].vipLevel = level;
  if (!users[key].vipGrantedAt) {
    users[key].vipGrantedAt = new Date().toISOString();
  }
  saveUsers(users);

  // Sync VIP tier directly to dedicated GameLand backend
  cloudRunUpdateVip(key, true, level);

  const session = getCurrentSessionUser();
  if (session && session.username.toLowerCase() === key) {
    const updatedSession: UserAccount = {
      ...session,
      isVip: true,
      vipLevel: level,
    };
    setCurrentSessionUser(updatedSession);
  }
  return true;
}

export function promoteAllUsersToVip(level: 'Gold' | 'Diamond' | 'Platinum' | 'VIP' = 'Gold'): void {
  const users = getStoredUsers();
  const now = new Date().toISOString();
  Object.keys(users).forEach((k) => {
    users[k].isVip = true;
    users[k].vipLevel = level;
    if (!users[k].vipGrantedAt) {
      users[k].vipGrantedAt = now;
    }
  });
  saveUsers(users);

  // Sync mass VIP status directly to dedicated GameLand backend
  cloudRunPromoteAllVip(level);

  const session = getCurrentSessionUser();
  if (session) {
    setCurrentSessionUser({
      ...session,
      isVip: true,
      vipLevel: level,
    });
  }
}

export function generateNewVipAccount(
  level: 'Gold' | 'Diamond' | 'Platinum' | 'VIP' = 'Gold'
): UserAccount & { passwordHash: string; tempPassword: string } {
  const users = getStoredUsers();
  const randomId = Math.floor(1000 + Math.random() * 9000);
  const username = `vip_member_${randomId}`;
  const now = new Date().toISOString();
  const pass = `Vip-${Math.random().toString(36).slice(2, 10)}!`;
  const encryptedPass = encryptPassword(pass);

  users[username] = {
    passwordHash: encryptedPass,
    name: `VIP ${level} Player #${randomId}`,
    email: `vip_${randomId}@gameland.vip`,
    createdAt: now,
    lastLogin: now,
    isAdmin: false,
    isVip: true,
    vipLevel: level,
    vipGrantedAt: now,
  };

  saveUsers(users);

  return {
    username,
    name: users[username].name,
    email: users[username].email,
    createdAt: now,
    lastLogin: now,
    isAdmin: false,
    isVip: true,
    vipLevel: level,
    vipGrantedAt: now,
    passwordHash: '',
    tempPassword: pass,
  };
}

export function deleteUserAccount(_username: string): boolean {
  console.warn('Account deletion is permanently disabled. User accounts are permanent and cannot be deleted.');
  return false;
}

export async function banUserAccount(
  username: string,
  options: { reason?: string; permanent?: boolean; durationHours?: number }
): Promise<{ success: boolean; error?: string }> {
  const key = username.toLowerCase();
  if (key === ADMIN_USERNAME.toLowerCase()) {
    return { success: false, error: 'Primary owner admin account cannot be banned.' };
  }

  const serverRes = await banUserOnServer(key, options);
  if (!serverRes.success) {
    return { success: false, error: serverRes.error || 'Failed to ban user account.' };
  }

  const users = getStoredUsers();
  if (users[key] && serverRes.user) {
    users[key] = {
      ...users[key],
      ...serverRes.user,
    };
    localStorage.setItem(USERS_KEY, JSON.stringify(users));
    window.dispatchEvent(new CustomEvent('gameland_users_updated', { detail: users }));
  }
  return { success: true };
}

export async function unbanUserAccount(
  username: string
): Promise<{ success: boolean; error?: string }> {
  const key = username.toLowerCase();
  const serverRes = await unbanUserOnServer(key);
  if (!serverRes.success) {
    return { success: false, error: serverRes.error || 'Failed to unban user account.' };
  }

  const users = getStoredUsers();
  if (users[key]) {
    users[key].isBanned = false;
    delete users[key].banReason;
    delete users[key].bannedAt;
    delete users[key].bannedUntil;
    delete users[key].bannedBy;
    localStorage.setItem(USERS_KEY, JSON.stringify(users));
    window.dispatchEvent(new CustomEvent('gameland_users_updated', { detail: users }));
  }
  return { success: true };
}

export function updateUserPassword(username: string, newPassword: string): boolean {
  if (!newPassword || newPassword.length < 4) return false;
  const users = getStoredUsers();
  const key = username.toLowerCase();
  if (!users[key]) return false;
  users[key].passwordHash = encryptPassword(newPassword);
  saveUsers(users);
  if (getAuthToken()) {
    updatePasswordOnServer(key, newPassword);
  }
  return true;
}

export function toggleUserAdminStatus(username: string): boolean {
  if (username.toLowerCase() === ADMIN_USERNAME.toLowerCase()) {
    return false; // Primary admin is permanently admin
  }
  const users = getStoredUsers();
  const key = username.toLowerCase();
  if (!users[key]) return false;
  const nextAdmin = !users[key].isAdmin;
  users[key].isAdmin = nextAdmin;
  saveUsers(users);
  if (getAuthToken()) {
    toggleAdminRoleOnServer(key, nextAdmin);
  }
  return true;
}

export function updateUserAvatar(username: string, avatarId: string): UserAccount | null {
  const users = getStoredUsers();
  const key = username.toLowerCase();
  
  if (!users[key]) {
    const session = getCurrentSessionUser();
    if (session) {
      const updatedSession: UserAccount = {
        ...session,
        avatar: avatarId,
      };
      setCurrentSessionUser(updatedSession);
      return updatedSession;
    }
    return null;
  }
  
  users[key] = {
    ...users[key],
    avatar: avatarId,
  };
  saveUsers(users);

  const baseAccount: UserAccount = {
    username: key,
    name: users[key].name,
    email: users[key].email,
    createdAt: users[key].createdAt,
    lastLogin: users[key].lastLogin,
    isAdmin: users[key].isAdmin,
    avatar: avatarId,
    isTestAccount: users[key].isTestAccount,
    testAccountUsed: users[key].testAccountUsed,
    testAccountUsedAt: users[key].testAccountUsedAt,
    isVip: users[key].isVip,
    vipLevel: users[key].vipLevel,
    vipGrantedAt: users[key].vipGrantedAt,
    loginStreak: users[key].loginStreak,
    lastStreakDate: users[key].lastStreakDate,
    hasPenguinBadge: users[key].hasPenguinBadge,
    mysteryGifts: users[key].mysteryGifts,
    activeProfileFrame: users[key].activeProfileFrame,
    unlockedTrophyIds: users[key].unlockedTrophyIds,
    points: users[key].points,
    purchasedItemIds: users[key].purchasedItemIds,
    unlockedTitles: users[key].unlockedTitles,
    pendingVipPass: users[key].pendingVipPass,
  };

  // Update current session user if matching or if session exists
  const session = getCurrentSessionUser();
  if (session && session.username.toLowerCase() === key) {
    const updatedSession: UserAccount = {
      ...session,
      avatar: avatarId,
    };
    setCurrentSessionUser(updatedSession);

    // Also update saved account in my saved accounts list
    saveToMyAccounts(updatedSession);

    return updatedSession;
  }

  return baseAccount;
}

export function getTestAccountsList(): (UserAccount & { passwordHash: string; used: boolean; usedAt?: string })[] {
  const users = getStoredUsers();
  return Object.entries(users)
    .filter(([_, record]) => record.isTestAccount)
    .map(([key, record]) => ({
      username: key,
      name: record.name,
      email: record.email,
      createdAt: record.createdAt,
      lastLogin: record.lastLogin,
      isAdmin: false,
      avatar: record.avatar,
      passwordHash: '',
      isTestAccount: true,
      used: !!record.testAccountUsed,
      usedAt: record.testAccountUsedAt,
    }));
}

export async function claimOneTimeTestAccountAsync(): Promise<{ success: boolean; error?: string; user?: UserAccount }> {
  if (hasDeviceUsedTestAccount()) {
    return {
      success: false,
      error: 'You have already used your 1-time test account pass on this browser. Test account passes are strictly limited to one use per user.',
    };
  }

  const serverRes = await claimTestPassOnServer();
  if (serverRes.success && serverRes.user && serverRes.token) {
    setAuthToken(serverRes.token);
    try {
      localStorage.setItem(DEVICE_USED_TEST_KEY, 'true');
    } catch (e) {
      console.error('Failed to set device test account flag', e);
    }
    const users = getStoredUsers();
    const key = serverRes.user.username.toLowerCase();
    users[key] = { ...serverRes.user, passwordHash: '' };
    localStorage.setItem(USERS_KEY, JSON.stringify(users));
    window.dispatchEvent(new CustomEvent('gameland_users_updated', { detail: users }));

    setCurrentSessionUser(serverRes.user);
    saveToMyAccounts(serverRes.user);
    return { success: true, user: serverRes.user };
  }

  return {
    success: false,
    error: serverRes.error || 'Unable to reach the GameLand server to claim a test pass.',
  };
}

export function claimOneTimeTestAccount(): { success: boolean; error?: string; user?: UserAccount } {
  if (hasDeviceUsedTestAccount()) {
    return {
      success: false,
      error: 'You have already used your 1-time test account pass on this browser. Test account passes are strictly limited to one use per user.',
    };
  }

  const users = getStoredUsers();
  let testKey = Object.keys(users).find(
    (k) => users[k].isTestAccount && (!users[k].testAccountUsed || isPassLimitOverrideActive())
  );

  if (!testKey) {
    const randomId = Math.floor(1000 + Math.random() * 9000);
    testKey = `test_pass_${randomId}`;
    const now = new Date().toISOString();
    users[testKey] = {
      passwordHash: encryptPassword(`guest_${randomId}_${now}`),
      name: `Single-Use Test Pass #${randomId}`,
      email: `test_${randomId}@gameland.test`,
      createdAt: now,
      lastLogin: now,
      isAdmin: false,
      isTestAccount: true,
      testAccountUsed: false,
    };
  }

  const record = users[testKey];
  const now = new Date().toISOString();
  record.testAccountUsed = true;
  record.testAccountUsedAt = now;
  record.lastLogin = now;

  saveUsers(users);

  try {
    localStorage.setItem(DEVICE_USED_TEST_KEY, 'true');
  } catch (e) {
    console.error('Failed to set device test account flag', e);
  }

  const user: UserAccount = {
    username: testKey,
    name: record.name,
    email: record.email,
    createdAt: record.createdAt,
    lastLogin: now,
    isAdmin: false,
    isTestAccount: true,
    testAccountUsed: true,
    testAccountUsedAt: now,
    avatar: record.avatar,
  };

  setCurrentSessionUser(user);
  saveToMyAccounts(user);

  return { success: true, user };
}

export function resetAllTestAccountsAdmin(): void {
  const users = getStoredUsers();
  Object.keys(users).forEach((key) => {
    if (users[key].isTestAccount) {
      users[key].testAccountUsed = false;
      delete users[key].testAccountUsedAt;
    }
  });
  saveUsers(users);
  resetDeviceTestAccountFlag();
}

export function generateNewTestPass(
  nameInput?: string
): UserAccount & { passwordHash: string; tempPassword: string } {
  const users = getStoredUsers();
  const randomId = Math.floor(1000 + Math.random() * 9000);
  const username = `test_pass_${randomId}`;
  const now = new Date().toISOString();
  const pass = `Pass-${Math.random().toString(36).slice(2, 10)}!`;
  const encryptedPass = encryptPassword(pass);

  users[username] = {
    passwordHash: encryptedPass,
    name: nameInput?.trim() || `Single-Use Test Pass #${randomId}`,
    email: `test_${randomId}@gameland.test`,
    createdAt: now,
    lastLogin: now,
    isAdmin: false,
    isTestAccount: true,
    testAccountUsed: false,
  };

  saveUsers(users);

  return {
    username,
    name: users[username].name,
    email: users[username].email,
    createdAt: now,
    lastLogin: now,
    isAdmin: false,
    isTestAccount: true,
    testAccountUsed: false,
    passwordHash: '',
    tempPassword: pass,
  };
}

export function getTodayDateString(): string {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getYesterdayDateString(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export const MYSTERY_GIFT_POOLS: Record<7 | 14 | 30, Omit<MysteryGiftItem, 'unlockedAt'>[]> = {
  7: [
    {
      id: 'frame-frost-7',
      milestone: 7,
      name: 'Frost Diamond Frame',
      description: 'An icy cyan glowing border that surrounds your profile avatar.',
      icon: '❄️',
      category: 'frame',
      frameClass: 'ring-2 ring-cyan-400 ring-offset-2 ring-offset-slate-900 shadow-lg shadow-cyan-500/50',
    },
    {
      id: 'item-scepter-7',
      milestone: 7,
      name: 'Glacier Scepter',
      description: 'A magical frozen wand carved from ancient polar ice.',
      icon: '🪄',
      category: 'item',
    },
    {
      id: 'title-explorer-7',
      milestone: 7,
      name: 'Ice Explorer Title',
      description: 'Exclusive title awarded for 7-day login streak dedication.',
      icon: '🧊',
      category: 'title',
    },
  ],
  14: [
    {
      id: 'frame-aurora-14',
      milestone: 14,
      name: 'Golden Aurora Halo',
      description: 'A radiant golden aura with subtle pulsing glow for your avatar.',
      icon: '✨',
      category: 'frame',
      frameClass: 'ring-2 ring-amber-400 ring-offset-2 ring-offset-slate-900 shadow-lg shadow-amber-500/50 animate-pulse',
    },
    {
      id: 'item-feather-14',
      milestone: 14,
      name: 'Phoenix Feather',
      description: 'A mythical glowing feather symbolizing passion and resilience.',
      icon: '🪶',
      category: 'item',
    },
    {
      id: 'title-champion-14',
      milestone: 14,
      name: 'Arctic Champion Title',
      description: 'Honorary title awarded for 14 consecutive days of check-ins.',
      icon: '👑',
      category: 'title',
    },
  ],
  30: [
    {
      id: 'frame-cosmic-30',
      milestone: 30,
      name: 'Neon Cosmic Nova',
      description: 'A brilliant fuchsia & neon violet cosmic ring for elite legends.',
      icon: '🌌',
      category: 'frame',
      frameClass: 'ring-2 ring-fuchsia-400 ring-offset-2 ring-offset-slate-900 shadow-xl shadow-fuchsia-500/70',
    },
    {
      id: 'item-orb-30',
      milestone: 30,
      name: 'Emperor Golden Orb',
      description: 'The legendary royal orb of the Penguin Kingdom.',
      icon: '🔮',
      category: 'item',
    },
    {
      id: 'title-overlord-30',
      milestone: 30,
      name: 'Penguin Overlord Title',
      description: 'The supreme title granted to monthly streak conquerors.',
      icon: '🐧',
      category: 'title',
    },
  ],
};

export function evaluateMysteryGifts(user: UserAccount): { updatedUser: UserAccount; newGift?: MysteryGiftItem } {
  const streak = user.loginStreak || 0;
  const milestones: (7 | 14 | 30)[] = [7, 14, 30];
  const existingGifts = user.mysteryGifts || [];

  let newlyGranted: MysteryGiftItem | undefined = undefined;
  const giftsToSet = [...existingGifts];
  let activeFrame = user.activeProfileFrame;

  for (const milestone of milestones) {
    if (streak >= milestone) {
      const alreadyHasMilestone = giftsToSet.some((g) => g.milestone === milestone);
      if (!alreadyHasMilestone) {
        const pool = MYSTERY_GIFT_POOLS[milestone];
        const randomIndex = Math.floor(Math.random() * pool.length);
        const selectedGift = pool[randomIndex];

        const giftToAward: MysteryGiftItem = {
          ...selectedGift,
          unlockedAt: new Date().toISOString(),
        };

        giftsToSet.push(giftToAward);
        newlyGranted = giftToAward;

        if (giftToAward.category === 'frame' && !activeFrame) {
          activeFrame = giftToAward.frameClass || giftToAward.id;
        }
      }
    }
  }

  const updatedUser: UserAccount = {
    ...user,
    mysteryGifts: giftsToSet,
    activeProfileFrame: activeFrame,
  };

  const users = getStoredUsers();
  const key = user.username.toLowerCase();
  if (users[key]) {
    users[key].mysteryGifts = giftsToSet;
    users[key].activeProfileFrame = activeFrame;
    saveUsers(users);
  }
  setCurrentSessionUser(updatedUser);

  return { updatedUser, newGift: newlyGranted };
}

export function setActiveProfileFrame(username: string, frameClass: string | undefined): UserAccount | null {
  const users = getStoredUsers();
  const key = username.toLowerCase();
  if (!users[key]) return null;

  users[key].activeProfileFrame = frameClass;
  saveUsers(users);

  const session = getCurrentSessionUser();
  if (session && session.username.toLowerCase() === key) {
    const updated: UserAccount = {
      ...session,
      activeProfileFrame: frameClass,
    };
    setCurrentSessionUser(updated);
    return updated;
  }
  return null;
}

export function processDailyLoginStreak(user: UserAccount): { user: UserAccount; newGift?: MysteryGiftItem } {
  const today = getTodayDateString();
  const yesterday = getYesterdayDateString();

  let currentStreak = user.loginStreak || 0;
  let lastDate = user.lastStreakDate || '';
  let hasBadge = !!user.hasPenguinBadge;

  if (lastDate === today) {
    if (currentStreak === 0) {
      currentStreak = 1;
    }
  } else if (lastDate === yesterday) {
    currentStreak += 1;
    lastDate = today;
  } else {
    currentStreak = 1;
    lastDate = today;
  }

  if (currentStreak >= 2) {
    hasBadge = true;
  }

  const updatedUser: UserAccount = {
    ...user,
    loginStreak: currentStreak,
    lastStreakDate: lastDate,
    hasPenguinBadge: hasBadge,
  };

  const users = getStoredUsers();
  const key = user.username.toLowerCase();
  if (users[key]) {
    users[key].loginStreak = currentStreak;
    users[key].lastStreakDate = lastDate;
    users[key].hasPenguinBadge = hasBadge;
    saveUsers(users);
  }

  setCurrentSessionUser(updatedUser);

  const { updatedUser: finalUser, newGift } = evaluateMysteryGifts(updatedUser);

  return { user: finalUser, newGift };
}

export function simulateNextDayLoginStreak(username: string): { user: UserAccount | null; newGift?: MysteryGiftItem } {
  const users = getStoredUsers();
  const key = username.toLowerCase();
  if (!users[key]) return { user: null };

  const currentStreak = (users[key].loginStreak || 1) + 1;
  const today = getTodayDateString();
  const hasBadge = currentStreak >= 2 ? true : !!users[key].hasPenguinBadge;

  users[key].loginStreak = currentStreak;
  users[key].lastStreakDate = today;
  users[key].hasPenguinBadge = hasBadge;
  saveUsers(users);

  const session = getCurrentSessionUser();
  let baseUser: UserAccount;
  if (session && session.username.toLowerCase() === key) {
    baseUser = {
      ...session,
      loginStreak: currentStreak,
      lastStreakDate: today,
      hasPenguinBadge: hasBadge,
    };
  } else {
    baseUser = {
      username: username,
      createdAt: users[key].createdAt,
      lastLogin: users[key].lastLogin,
      loginStreak: currentStreak,
      lastStreakDate: today,
      hasPenguinBadge: hasBadge,
      mysteryGifts: users[key].mysteryGifts || [],
      activeProfileFrame: users[key].activeProfileFrame,
    };
  }

  setCurrentSessionUser(baseUser);
  const { updatedUser, newGift } = evaluateMysteryGifts(baseUser);

  return { user: updatedUser, newGift };
}

// ==========================================
// GAMELAND POINT SYSTEM & STORE PERSISTENCE
// ==========================================

const GUEST_POINTS_KEY = 'gameland_guest_points_v1';

export function getUserPoints(user?: UserAccount | null): number {
  if (user) {
    return typeof user.points === 'number' ? user.points : 10; // Default 10 bonus points
  }
  try {
    const raw = localStorage.getItem(GUEST_POINTS_KEY);
    if (raw === null) {
      localStorage.setItem(GUEST_POINTS_KEY, '10'); // Welcome bonus
      return 10;
    }
    return parseInt(raw, 10) || 0;
  } catch {
    return 10;
  }
}

export function getDailyPointsEarned(username?: string): number {
  try {
    const today = new Date().toISOString().split('T')[0];
    const key = `PEBBLES_DAILY_POINTS_${username ? username.toLowerCase() : 'guest'}_${today}`;
    return parseInt(localStorage.getItem(key) || '0', 10) || 0;
  } catch {
    return 0;
  }
}

export function awardGamePoints(
  username?: string,
  baseAmount: number = 1
): { earned: number; totalPoints: number; multiplier: number; user: UserAccount | null; dailyCapReached?: boolean } {
  const MAX_DAILY_POINTS = 10;
  let multiplier = 1.0;
  let activeUser: UserAccount | null = null;

  const userKey = username ? username.toLowerCase() : 'guest';
  const today = new Date().toISOString().split('T')[0];
  const storageKey = `PEBBLES_DAILY_POINTS_${userKey}_${today}`;
  const alreadyEarnedToday = getDailyPointsEarned(username);

  if (alreadyEarnedToday >= MAX_DAILY_POINTS) {
    const currentPoints = getUserPoints(username ? ({ username } as UserAccount) : null);
    return {
      earned: 0,
      totalPoints: currentPoints,
      multiplier: 1,
      user: username ? getCurrentSessionUser() : null,
      dailyCapReached: true,
    };
  }

  if (username) {
    const users = getStoredUsers();
    const key = username.toLowerCase();
    const record = users[key];
    const session = getCurrentSessionUser();

    if (record) {
      const currentLevel = record.vipLevel || 'Gold';
      if (record.isAdmin || username.toLowerCase() === 'pebblesthepenguinishaany83') {
        multiplier = 2.5;
      } else if (record.isVip) {
        if (currentLevel === 'Diamond') multiplier = 2.0;
        else if (currentLevel === 'Platinum') multiplier = 1.5;
        else multiplier = 1.25;
      }

      try {
        const rawAdmin = localStorage.getItem('gameland_admin_global_settings_v1');
        if (rawAdmin) {
          const parsed = JSON.parse(rawAdmin);
          if (parsed && parsed.doublePointsActive) {
            multiplier *= 2.0;
          }
        }
      } catch (e) {
        // ignore
      }

      const calculatedEarned = Math.max(1, Math.ceil(baseAmount * multiplier));
      const earned = Math.min(calculatedEarned, MAX_DAILY_POINTS - alreadyEarnedToday);
      const currentPoints = typeof record.points === 'number' ? record.points : 10;
      const totalPoints = currentPoints + earned;

      record.points = totalPoints;
      saveUsers(users);

      // Persist coins to dedicated GameLand authoritative backend
      cloudRunUpdateCoins(key, earned, 'add', 'game_reward');

      try {
        localStorage.setItem(storageKey, (alreadyEarnedToday + earned).toString());
      } catch (e) {
        console.error('Failed to save daily points', e);
      }

      if (session && session.username.toLowerCase() === key) {
        activeUser = {
          ...session,
          points: totalPoints,
          isVip: record.isVip,
          vipLevel: record.vipLevel,
        };
        setCurrentSessionUser(activeUser);
      }

      return {
        earned,
        totalPoints,
        multiplier,
        user: activeUser,
        dailyCapReached: alreadyEarnedToday + earned >= MAX_DAILY_POINTS,
      };
    }
  }

  // Guest Points Fallback
  const currentGuest = getUserPoints(null);
  const calculatedEarned = Math.max(1, Math.ceil(baseAmount * multiplier));
  const earned = Math.min(calculatedEarned, MAX_DAILY_POINTS - alreadyEarnedToday);
  const totalPoints = currentGuest + earned;

  try {
    localStorage.setItem(GUEST_POINTS_KEY, totalPoints.toString());
    localStorage.setItem(storageKey, (alreadyEarnedToday + earned).toString());
  } catch (e) {
    console.error('Failed to update guest points', e);
  }

  return {
    earned,
    totalPoints,
    multiplier,
    user: null,
    dailyCapReached: alreadyEarnedToday + earned >= MAX_DAILY_POINTS,
  };
}

export const VIP_TIER_PRICES = {
  Gold: 100,
  Platinum: 250,
  Diamond: 500,
};

export function upgradeVipLevelWithPoints(
  user: UserAccount | null,
  targetTier: 'Gold' | 'Platinum' | 'Diamond'
): { success: boolean; message: string; user: UserAccount | null; newPoints: number } {
  if (!user) {
    return { success: false, message: 'Please sign in to upgrade your VIP level.', user: null, newPoints: 0 };
  }

  const currentPoints = getUserPoints(user);
  const currentTier = user.isVip ? (user.vipLevel || 'Gold') : null;

  const targetPrice = VIP_TIER_PRICES[targetTier];
  const currentTierVal = currentTier ? VIP_TIER_PRICES[currentTier as keyof typeof VIP_TIER_PRICES] || 0 : 0;

  if (currentTier === targetTier) {
    return { success: false, message: `You are already on VIP ${targetTier} level!`, user, newPoints: currentPoints };
  }

  const upgradeCost = Math.max(0, targetPrice - currentTierVal);

  if (currentPoints < upgradeCost) {
    const missing = upgradeCost - currentPoints;
    return {
      success: false,
      message: `Insufficient points! VIP ${targetTier} upgrade costs 🪙 ${upgradeCost} PTS (you have 🪙 ${currentPoints} PTS). You need 🪙 ${missing} more points. Play games to earn points!`,
      user,
      newPoints: currentPoints,
    };
  }

  const newPoints = currentPoints - upgradeCost;
  const users = getStoredUsers();
  const key = user.username.toLowerCase();
  const record = users[key];

  if (!record) {
    return { success: false, message: 'User record not found.', user, newPoints: currentPoints };
  }

  if (record.pendingVipPass) {
    return {
      success: false,
      message: `⏳ You already have a pending VIP request ("${record.pendingVipPass.name}") under Admin review! Please wait for an Admin to approve it.`,
      user,
      newPoints: currentPoints,
    };
  }

  // Admins get instant VIP activation
  if (user.isAdmin || user.username.toLowerCase() === 'pebblesthepenguinishaany83') {
    record.points = newPoints;
    record.isVip = true;
    record.vipLevel = targetTier;
    if (!record.vipGrantedAt) {
      record.vipGrantedAt = new Date().toISOString();
    }
    const storeItemId = `store-vip-${targetTier.toLowerCase()}`;
    const purchased = record.purchasedItemIds || [];
    if (!purchased.includes(storeItemId)) {
      purchased.push(storeItemId);
    }
    record.purchasedItemIds = purchased;

    saveUsers(users);

    const updatedUser: UserAccount = {
      ...user,
      points: newPoints,
      isVip: true,
      vipLevel: targetTier,
    };

    const session = getCurrentSessionUser();
    if (session && session.username.toLowerCase() === key) {
      setCurrentSessionUser(updatedUser);
    }

    return {
      success: true,
      message: `⚡ Admin override: VIP ${targetTier} Level activated for 🪙 ${upgradeCost} PTS!`,
      user: updatedUser,
      newPoints,
    };
  }

  // Regular Users: Deduct points & submit Pending VIP order for Admin Approval
  record.points = newPoints;
  const storeItemId = `store-vip-${targetTier.toLowerCase()}`;
  const purchased = record.purchasedItemIds || [];
  if (!purchased.includes(storeItemId)) {
    purchased.push(storeItemId);
  }
  record.purchasedItemIds = purchased;

  const pending: PendingVipPass = {
    id: storeItemId,
    name: `VIP ${targetTier} Pass Upgrade`,
    vipTier: targetTier,
    price: upgradeCost,
    requestedAt: new Date().toISOString(),
    status: 'processing',
  };
  record.pendingVipPass = pending;

  saveUsers(users);
  if (getAuthToken()) {
    cloudRunUpdateCoins(key, upgradeCost, 'deduct', `vip_upgrade_${targetTier.toLowerCase()}`);
    void submitOrderToServer({
      purchasedItemId: storeItemId,
      pendingVipPass: pending,
    });
  }

  const updatedUser: UserAccount = {
    ...user,
    points: newPoints,
    pendingVipPass: pending,
  };

  const session = getCurrentSessionUser();
  if (session && session.username.toLowerCase() === key) {
    setCurrentSessionUser(updatedUser);
  }

  return {
    success: true,
    message: `⏳ VIP ${targetTier} Upgrade Order Submitted for 🪙 ${upgradeCost} PTS! An Admin must review and approve your VIP tier request in the Admin Control Panel.`,
    user: updatedUser,
    newPoints,
  };
}

export function purchaseStoreItem(
  user: UserAccount | null,
  item: {
    id: string;
    name: string;
    price: number;
    category: 'vip' | 'frame' | 'booster' | 'title' | 'mystery' | 'snack';
    vipTier?: 'Gold' | 'Platinum' | 'Diamond';
    frameClass?: string;
    titleBadge?: string;
  }
): { success: boolean; message: string; user?: UserAccount | null; newPoints: number } {
  const currentPoints = getUserPoints(user);

  if (currentPoints < item.price) {
    return {
      success: false,
      message: `Insufficient points! You need 🪙 ${item.price - currentPoints} more points to unlock "${item.name}". Play more games to earn points!`,
      newPoints: currentPoints,
      user,
    };
  }

  let newPoints = currentPoints - item.price;

  if (user) {
    const users = getStoredUsers();
    const key = user.username.toLowerCase();
    const record = users[key];

    if (!record) {
      return { success: false, message: 'User record not found.', newPoints: currentPoints, user };
    }

    if (item.category === 'vip' && item.vipTier && record.pendingVipPass) {
      return {
        success: false,
        message: `⏳ You already have a pending VIP order ("${record.pendingVipPass.name}") under Admin review!`,
        newPoints: currentPoints,
        user,
      };
    }

    record.points = newPoints;
    const purchased = record.purchasedItemIds || [];
    if (!purchased.includes(item.id)) {
      purchased.push(item.id);
    }
    record.purchasedItemIds = purchased;

    // Deduct coins on dedicated GameLand authoritative backend
    cloudRunUpdateCoins(key, item.price, 'deduct', `store_purchase_${item.id}`);

    // Apply Specific Category Benefits
    let successMsg = `Successfully purchased "${item.name}" for 🪙 ${item.price} PTS!`;

    if (item.category === 'vip' && item.vipTier) {
      if (user.isAdmin || user.username.toLowerCase() === 'pebblesthepenguinishaany83') {
        record.isVip = true;
        record.vipLevel = item.vipTier;
        record.vipGrantedAt = new Date().toISOString();
        delete record.pendingVipPass;
        successMsg = `👑 Admin override: VIP ${item.vipTier} Pass activated!`;
      } else {
        const pending: PendingVipPass = {
          id: item.id,
          name: item.name,
          vipTier: item.vipTier,
          price: item.price,
          requestedAt: new Date().toISOString(),
          status: 'processing',
        };
        record.pendingVipPass = pending;
        successMsg = `⏳ VIP Pass Order Submitted for 🪙 ${item.price} PTS! An Admin must review & approve your VIP ${item.vipTier} upgrade before it takes effect.`;
      }
    } else if (item.category === 'frame' && item.frameClass) {
      record.activeProfileFrame = item.frameClass;
      successMsg = `✨ Unlocked and equipped "${item.name}" profile frame!`;
    } else if (item.category === 'title' && item.titleBadge) {
      const titles = record.unlockedTitles || [];
      if (!titles.includes(item.titleBadge)) titles.push(item.titleBadge);
      record.unlockedTitles = titles;
      successMsg = `👑 Claimed "${item.titleBadge}" exclusive user title!`;
    } else if (item.category === 'mystery') {
      let poolKey: 7 | 14 | 30 = 7;
      if (item.id === 'store-mystery-legend') poolKey = 30;
      else if (item.id === 'store-mystery-mega') poolKey = 14;

      const pool = MYSTERY_GIFT_POOLS[poolKey];
      const randomGift = pool[Math.floor(Math.random() * pool.length)];
      const gifts = record.mysteryGifts || [];
      const newGiftItem: MysteryGiftItem = {
        ...randomGift,
        unlockedAt: new Date().toISOString(),
      };
      gifts.push(newGiftItem);
      record.mysteryGifts = gifts;

      if (newGiftItem.category === 'frame' && newGiftItem.frameClass) {
        record.activeProfileFrame = newGiftItem.frameClass;
      } else if (newGiftItem.category === 'title' && newGiftItem.name) {
        const titles = record.unlockedTitles || [];
        if (!titles.includes(newGiftItem.name)) titles.push(newGiftItem.name);
        record.unlockedTitles = titles;
      }

      successMsg = `🎁 Unboxed "${item.name}"! Received: "${newGiftItem.name}" (${newGiftItem.icon})!`;
    } else if (item.category === 'booster') {
      let bonusGain = 15;
      if (item.id === 'store-booster-pts-2x') bonusGain = 25;
      else if (item.id === 'store-booster-lucky') bonusGain = 20;

      record.points = (record.points || 0) + bonusGain;
      newPoints = record.points;
      if (getAuthToken()) {
        cloudRunUpdateCoins(key, bonusGain, 'add', `store_booster_${item.id}`);
      }
      successMsg = `⚡ Activated "${item.name}"! Bonus windfall 🪙 +${bonusGain} PTS credited to balance!`;
    } else if (item.category === 'snack') {
      const inv = { ...(record.snacksInventory || {}) };
      inv[item.id] = (inv[item.id] || 0) + 1;
      record.snacksInventory = inv;
      successMsg = `🐟 Packed 1x "${item.name}" into your Snack Bag! Click Pebbles on your screen to feed him!`;
    }

    saveUsers(users);
    if (getAuthToken()) {
      void submitOrderToServer({
        purchasedItemId: item.id,
        pendingVipPass: record.pendingVipPass,
        activeProfileFrame: record.activeProfileFrame,
        unlockedTitles: record.unlockedTitles,
        mysteryGifts: record.mysteryGifts,
        snacksInventory: record.snacksInventory,
      });
    }

    const updatedSessionUser: UserAccount = {
      ...user,
      points: newPoints,
      isVip: record.isVip,
      vipLevel: record.vipLevel,
      activeProfileFrame: record.activeProfileFrame,
      purchasedItemIds: record.purchasedItemIds,
      unlockedTitles: record.unlockedTitles,
      mysteryGifts: record.mysteryGifts,
      pendingVipPass: record.pendingVipPass,
      snacksInventory: record.snacksInventory,
      penguinHappiness: record.penguinHappiness,
      penguinFeedCount: record.penguinFeedCount,
    };

    setCurrentSessionUser(updatedSessionUser);

    window.dispatchEvent(new CustomEvent('gameland_snacks_updated', {
      detail: { inventory: record.snacksInventory }
    }));

    return {
      success: true,
      message: successMsg,
      newPoints,
      user: updatedSessionUser,
    };
  }

  // Guest Purchase Handling
  try {
    localStorage.setItem(GUEST_POINTS_KEY, newPoints.toString());
  } catch (e) {
    console.error('Failed to update guest points', e);
  }

  let guestMsg = `Purchased "${item.name}" for 🪙 ${item.price} PTS!`;
  if (item.category === 'snack') {
    try {
      const raw = localStorage.getItem('gameland_guest_snacks_inventory_v1');
      const inv = raw ? JSON.parse(raw) : {};
      inv[item.id] = (inv[item.id] || 0) + 1;
      localStorage.setItem('gameland_guest_snacks_inventory_v1', JSON.stringify(inv));
      window.dispatchEvent(new CustomEvent('gameland_snacks_updated', {
        detail: { inventory: inv }
      }));
    } catch (e) {
      console.error('Failed to save guest snack', e);
    }
    guestMsg = `🐟 Packed 1x "${item.name}"! Click Pebbles on your screen to feed him!`;
  } else if (item.category === 'vip' && item.vipTier) {
    const guestPending: PendingVipPass = {
      id: item.id,
      name: item.name,
      vipTier: item.vipTier,
      price: item.price,
      requestedAt: new Date().toISOString(),
      status: 'processing',
    };
    try {
      localStorage.setItem('gameland_guest_pending_vip', JSON.stringify(guestPending));
    } catch (e) {
      console.error('Failed to set guest pending vip', e);
    }
    guestMsg = `⏳ VIP Pass Order Submitted! Your order for "${item.name}" is now PROCESSING.`;
  }

  return {
    success: true,
    message: guestMsg,
    newPoints,
    user: null,
  };
}

export function getUserSnacksInventory(user?: UserAccount | null): Record<string, number> {
  if (user) {
    const users = getStoredUsers();
    const record = users[user.username.toLowerCase()];
    return record?.snacksInventory || user.snacksInventory || {};
  }
  try {
    const raw = localStorage.getItem('gameland_guest_snacks_inventory_v1');
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function getPenguinStats(user?: UserAccount | null): { happiness: number; totalFed: number } {
  if (user) {
    const users = getStoredUsers();
    const record = users[user.username.toLowerCase()];
    return {
      happiness: record?.penguinHappiness ?? user.penguinHappiness ?? 85,
      totalFed: record?.penguinFeedCount ?? user.penguinFeedCount ?? 0,
    };
  }
  try {
    const hap = parseInt(localStorage.getItem('gameland_guest_penguin_happiness') || '85', 10);
    const fed = parseInt(localStorage.getItem('gameland_guest_penguin_feed_count') || '0', 10);
    return { happiness: hap, totalFed: fed };
  } catch {
    return { happiness: 85, totalFed: 0 };
  }
}

export function feedPenguinSnack(
  user: UserAccount | null,
  snackId: string
): {
  success: boolean;
  message: string;
  user: UserAccount | null;
  remaining: number;
  snackItem?: PenguinSnackItem;
  happiness: number;
  totalFed: number;
} {
  const snack = PENGUIN_SNACKS.find((s) => s.id === snackId);
  if (!snack) {
    return { success: false, message: 'Unknown snack item.', user, remaining: 0, happiness: 85, totalFed: 0 };
  }

  if (user) {
    const users = getStoredUsers();
    const key = user.username.toLowerCase();
    const record = users[key];
    if (!record) {
      return { success: false, message: 'User account record not found.', user, remaining: 0, happiness: 85, totalFed: 0 };
    }

    const inv = { ...(record.snacksInventory || {}) };
    const currentCount = inv[snackId] || 0;
    if (currentCount <= 0) {
      return {
        success: false,
        message: `You don't have any "${snack.name}" to feed Pebbles. Visit the Store to grab some!`,
        user,
        remaining: 0,
        happiness: record.penguinHappiness ?? 85,
        totalFed: record.penguinFeedCount ?? 0,
      };
    }

    const remaining = currentCount - 1;
    if (remaining <= 0) {
      delete inv[snackId];
    } else {
      inv[snackId] = remaining;
    }
    record.snacksInventory = inv;
    const newTotalFed = (record.penguinFeedCount || 0) + 1;
    record.penguinFeedCount = newTotalFed;
    const newHappiness = Math.min(100, (record.penguinHappiness ?? 85) + snack.hearts * 4);
    record.penguinHappiness = newHappiness;

    saveUsers(users);

    const updatedUser: UserAccount = {
      ...user,
      snacksInventory: record.snacksInventory,
      penguinHappiness: newHappiness,
      penguinFeedCount: newTotalFed,
    };
    setCurrentSessionUser(updatedUser);

    window.dispatchEvent(
      new CustomEvent('gameland_penguin_fed', {
        detail: {
          snack,
          happiness: newHappiness,
          totalFed: newTotalFed,
          remaining,
          username: user.username,
        },
      })
    );
    window.dispatchEvent(
      new CustomEvent('gameland_snacks_updated', {
        detail: { inventory: inv },
      })
    );

    return {
      success: true,
      message: snack.joyMessage,
      user: updatedUser,
      remaining,
      snackItem: snack,
      happiness: newHappiness,
      totalFed: newTotalFed,
    };
  }

  // Guest feeding logic
  let guestInv: Record<string, number> = {};
  let happiness = 85;
  let totalFed = 0;
  try {
    const raw = localStorage.getItem('gameland_guest_snacks_inventory_v1');
    guestInv = raw ? JSON.parse(raw) : {};
    happiness = parseInt(localStorage.getItem('gameland_guest_penguin_happiness') || '85', 10);
    totalFed = parseInt(localStorage.getItem('gameland_guest_penguin_feed_count') || '0', 10);
  } catch (e) {
    console.error('Failed to parse guest snacks', e);
  }

  const currentCount = guestInv[snackId] || 0;
  if (currentCount <= 0) {
    return {
      success: false,
      message: `You don't have any "${snack.name}" to feed Pebbles. Visit the Store to grab some!`,
      user: null,
      remaining: 0,
      happiness,
      totalFed,
    };
  }

  const remaining = currentCount - 1;
  if (remaining <= 0) {
    delete guestInv[snackId];
  } else {
    guestInv[snackId] = remaining;
  }
  totalFed += 1;
  happiness = Math.min(100, happiness + snack.hearts * 4);

  try {
    localStorage.setItem('gameland_guest_snacks_inventory_v1', JSON.stringify(guestInv));
    localStorage.setItem('gameland_guest_penguin_happiness', happiness.toString());
    localStorage.setItem('gameland_guest_penguin_feed_count', totalFed.toString());
  } catch (e) {
    console.error('Failed to save guest snack feed', e);
  }

  window.dispatchEvent(
    new CustomEvent('gameland_penguin_fed', {
      detail: {
        snack,
        happiness,
        totalFed,
        remaining,
        username: 'Guest',
      },
    })
  );
  window.dispatchEvent(
    new CustomEvent('gameland_snacks_updated', {
      detail: { inventory: guestInv },
    })
  );

  return {
    success: true,
    message: snack.joyMessage,
    user: null,
    remaining,
    snackItem: snack,
    happiness,
    totalFed,
  };
}

export function getUserPendingVipPass(user?: UserAccount | null): PendingVipPass | null {
  if (user?.pendingVipPass) {
    return user.pendingVipPass;
  }
  try {
    const raw = localStorage.getItem('gameland_guest_pending_vip');
    if (raw) {
      return JSON.parse(raw);
    }
  } catch (e) {
    console.error('Failed to parse guest pending vip', e);
  }
  return null;
}

export function approvePendingVipPass(user?: UserAccount | null): { success: boolean; message: string; user: UserAccount | null } {
  if (user) {
    const users = getStoredUsers();
    const key = user.username.toLowerCase();
    const record = users[key];
    const session = getCurrentSessionUser();

    if (record && record.pendingVipPass) {
      const pending = record.pendingVipPass;
      record.isVip = true;
      record.vipLevel = pending.vipTier;
      record.vipGrantedAt = new Date().toISOString();
      delete record.pendingVipPass;

      saveUsers(users);

      const updatedUser: UserAccount = {
        ...user,
        isVip: true,
        vipLevel: pending.vipTier,
        pendingVipPass: undefined,
      };

      if (session && session.username.toLowerCase() === key) {
        setCurrentSessionUser(updatedUser);
      }

      return {
        success: true,
        message: `🎉 VIP Pass Activated! You are now VIP ${pending.vipTier} Status!`,
        user: updatedUser,
      };
    }
  }

  // Guest handling
  try {
    const raw = localStorage.getItem('gameland_guest_pending_vip');
    if (raw) {
      const pending: PendingVipPass = JSON.parse(raw);
      localStorage.removeItem('gameland_guest_pending_vip');
      return {
        success: true,
        message: `🎉 VIP Pass Activated! VIP ${pending.vipTier} Status enabled!`,
        user: null,
      };
    }
  } catch (e) {
    console.error('Failed to approve guest pending vip', e);
  }

  return { success: false, message: 'No pending VIP pass to approve.', user: user || null };
}

export function cancelPendingVipPass(user?: UserAccount | null): { success: boolean; message: string; user: UserAccount | null; newPoints: number } {
  if (user) {
    const users = getStoredUsers();
    const key = user.username.toLowerCase();
    const record = users[key];
    const session = getCurrentSessionUser();

    if (record && record.pendingVipPass) {
      const pending = record.pendingVipPass;
      const refundedPoints = (record.points || 0) + pending.price;
      record.points = refundedPoints;
      if (record.purchasedItemIds) {
        record.purchasedItemIds = record.purchasedItemIds.filter((id) => id !== pending.id);
      }
      delete record.pendingVipPass;

      saveUsers(users);
      if (getAuthToken()) {
        void cancelVipOrderOnServer();
      }

      const updatedUser: UserAccount = {
        ...user,
        points: refundedPoints,
        pendingVipPass: undefined,
        purchasedItemIds: record.purchasedItemIds,
      };

      if (session && session.username.toLowerCase() === key) {
        setCurrentSessionUser(updatedUser);
      }

      return {
        success: true,
        message: `Refunded 🪙 ${pending.price} PTS for canceled VIP request.`,
        user: updatedUser,
        newPoints: refundedPoints,
      };
    }
  }

  // Guest cancel
  let currentGuestPts = getUserPoints(null);
  try {
    const raw = localStorage.getItem('gameland_guest_pending_vip');
    if (raw) {
      const pending: PendingVipPass = JSON.parse(raw);
      currentGuestPts += pending.price;
      localStorage.setItem(GUEST_POINTS_KEY, currentGuestPts.toString());
      localStorage.removeItem('gameland_guest_pending_vip');
      return {
        success: true,
        message: `Refunded 🪙 ${pending.price} PTS for canceled VIP request.`,
        user: null,
        newPoints: currentGuestPts,
      };
    }
  } catch (e) {
    console.error('Failed to cancel guest pending vip', e);
  }

  return { success: false, message: 'No pending VIP pass found.', user: user || null, newPoints: currentGuestPts };
}

export function grantAdminPointsToUser(
  username: string,
  amount: number
): { success: boolean; newTotal: number; user: UserAccount | null } {
  if (!username || username.toLowerCase() === 'guest') {
    const currentGuest = getUserPoints(null);
    const newTotal = currentGuest + amount;
    try {
      localStorage.setItem(GUEST_POINTS_KEY, newTotal.toString());
    } catch (e) {
      console.error('Failed to update guest points', e);
    }
    return { success: true, newTotal, user: null };
  }

  const users = getStoredUsers();
  const key = username.toLowerCase();
  const record = users[key];

  if (!record) {
    // If user record wasn't found in db, fallback to guest or create
    const currentGuest = getUserPoints(null);
    const newTotal = currentGuest + amount;
    try {
      localStorage.setItem(GUEST_POINTS_KEY, newTotal.toString());
    } catch (e) {
      console.error(e);
    }
    return { success: true, newTotal, user: null };
  }

  const current = typeof record.points === 'number' ? record.points : 10;
  const newTotal = current + amount;
  record.points = newTotal;
  saveUsers(users);

  // Sync granted coins to dedicated GameLand authoritative backend
  cloudRunUpdateCoins(key, amount, 'add', 'admin_grant');

  const session = getCurrentSessionUser();
  let updatedSessionUser: UserAccount | null = null;
  if (session && session.username.toLowerCase() === key) {
    updatedSessionUser = {
      ...session,
      points: newTotal,
    };
    setCurrentSessionUser(updatedSessionUser);
  }

  const userAccount: UserAccount = {
    username: key,
    name: record.name,
    email: record.email,
    points: newTotal,
    isAdmin: record.isAdmin,
    isVip: record.isVip,
    vipLevel: record.vipLevel,
    createdAt: new Date().toISOString(),
    lastLogin: new Date().toISOString(),
  };

  return { success: true, newTotal, user: updatedSessionUser || userAccount };
}

export function setUserPointsBalance(username: string, newPoints: number): boolean {
  const users = getStoredUsers();
  const key = username.toLowerCase();
  const record = users[key];
  if (!record) return false;

  record.points = Math.max(0, newPoints);
  saveUsers(users);

  // Set coins on dedicated GameLand authoritative backend
  cloudRunUpdateCoins(key, Math.max(0, newPoints), 'set', 'admin_set_balance');

  const session = getCurrentSessionUser();
  if (session && session.username.toLowerCase() === key) {
    setCurrentSessionUser({
      ...session,
      points: Math.max(0, newPoints),
    });
  }
  return true;
}

export function grantMassPointBonus(amount: number): number {
  const users = getStoredUsers();
  let count = 0;
  Object.keys(users).forEach((key) => {
    const record = users[key];
    const current = typeof record.points === 'number' ? record.points : 10;
    record.points = current + amount;
    count++;
  });
  saveUsers(users);

  // Airdrop mass coins across all accounts on dedicated GameLand authoritative backend
  cloudRunMassCoins(amount, 'admin_mass_bonus');

  const session = getCurrentSessionUser();
  if (session) {
    const current = typeof session.points === 'number' ? session.points : 10;
    setCurrentSessionUser({
      ...session,
      points: current + amount,
    });
  }
  return count;
}

export function getAllPendingVipOrders(): { username: string; name?: string; email?: string; pending: PendingVipPass }[] {
  const users = getStoredUsers();
  const list: { username: string; name?: string; email?: string; pending: PendingVipPass }[] = [];

  Object.entries(users).forEach(([key, record]) => {
    if (record.pendingVipPass) {
      list.push({
        username: key,
        name: record.name,
        email: record.email,
        pending: record.pendingVipPass,
      });
    }
  });

  // Include guest pending if present
  try {
    const guestRaw = localStorage.getItem('gameland_guest_pending_vip');
    if (guestRaw) {
      list.push({
        username: 'Guest User (Unregistered)',
        name: 'Guest Player',
        pending: JSON.parse(guestRaw),
      });
    }
  } catch (e) {
    console.error('Failed to read guest pending vip', e);
  }

  return list;
}

export function adminApproveVipOrderByUsername(targetUsername: string): boolean {
  if (targetUsername.startsWith('Guest User')) {
    try {
      localStorage.removeItem('gameland_guest_pending_vip');
      return true;
    } catch {
      return false;
    }
  }

  const users = getStoredUsers();
  const key = targetUsername.toLowerCase();
  const record = users[key];
  if (!record || !record.pendingVipPass) return false;

  const pending = record.pendingVipPass;
  record.isVip = true;
  record.vipLevel = pending.vipTier;
  record.vipGrantedAt = new Date().toISOString();
  delete record.pendingVipPass;

  saveUsers(users);

  // Resolve pending VIP order on backend
  void resolveVipOrderOnServer(key, 'approve');
  cloudRunUpdateVip(key, true, pending.vipTier);

  const session = getCurrentSessionUser();
  if (session && session.username.toLowerCase() === key) {
    setCurrentSessionUser({
      ...session,
      isVip: true,
      vipLevel: pending.vipTier,
      pendingVipPass: undefined,
    });
  }
  return true;
}

export function adminRejectVipOrderByUsername(targetUsername: string): boolean {
  if (targetUsername.startsWith('Guest User')) {
    try {
      const raw = localStorage.getItem('gameland_guest_pending_vip');
      if (raw) {
        const pending = JSON.parse(raw);
        const currentPts = getUserPoints(null);
        localStorage.setItem(GUEST_POINTS_KEY, (currentPts + pending.price).toString());
        localStorage.removeItem('gameland_guest_pending_vip');
        return true;
      }
    } catch {
      return false;
    }
    return false;
  }

  const users = getStoredUsers();
  const key = targetUsername.toLowerCase();
  const record = users[key];
  if (!record || !record.pendingVipPass) return false;

  const pending = record.pendingVipPass;
  const current = typeof record.points === 'number' ? record.points : 0;
  record.points = current + pending.price;
  if (record.purchasedItemIds) {
    record.purchasedItemIds = record.purchasedItemIds.filter((id) => id !== pending.id);
  }
  delete record.pendingVipPass;

  saveUsers(users);

  // Resolve & refund on backend
  void resolveVipOrderOnServer(key, 'reject');

  const session = getCurrentSessionUser();
  if (session && session.username.toLowerCase() === key) {
    setCurrentSessionUser({
      ...session,
      points: record.points,
      pendingVipPass: undefined,
      purchasedItemIds: record.purchasedItemIds,
    });
  }
  return true;
}

// Users sync only occurs after authenticated sign-in via socketClient
