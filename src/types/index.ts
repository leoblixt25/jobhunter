export type NavItem = {
  title: string;
  href: string;
  icon: string;
  description?: string;
  badge?: string;
};

export type UserRole = "user" | "admin";

export type AppUser = {
  id: string;
  email: string;
  displayName: string | null;
  photoURL: string | null;
  role: UserRole;
};

export type ApiError = {
  code: string;
  message: string;
  details?: unknown;
};

export type ApiResponse<T> = {
  data: T;
  meta?: {
    requestId?: string;
    nextCursor?: string | null;
    hasMore?: boolean;
  };
};
