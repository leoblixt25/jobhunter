import { Badge } from "@/components/ui/badge";

export function CompletionIndicator({ score }: { score: number }) {
  return (
    <Badge variant={score >= 90 ? "success" : score >= 50 ? "warning" : "secondary"}>
      Profile {score}%
    </Badge>
  );
}
