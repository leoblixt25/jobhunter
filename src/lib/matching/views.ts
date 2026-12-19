export const matchViews = ["recommended", "new", "saved", "rejected"] as const;
export type MatchViewName = (typeof matchViews)[number];
