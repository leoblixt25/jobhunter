import { CheckCircle2, CircleAlert } from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";

type CompletionCardProps = {
  score: number;
  missing: string[];
};

export function CompletionCard({ score, missing }: CompletionCardProps) {
  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="text-base">Profile completion</CardTitle>
          <Badge variant={score >= 90 ? "success" : "secondary"}>{score}%</Badge>
        </div>
        <CardDescription>
          A complete profile improves job matching and application drafting.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <Progress value={score} aria-label={`Profile ${score}% complete`} />
        {missing.length === 0 ? (
          <p className="flex items-center gap-2 text-sm text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            Your profile is complete.
          </p>
        ) : (
          <div className="space-y-2">
            <p className="flex items-center gap-2 text-sm font-medium">
              <CircleAlert className="text-muted-foreground h-4 w-4" aria-hidden="true" />
              Still needed:
            </p>
            <ul className="text-muted-foreground grid gap-1 text-sm sm:grid-cols-2">
              {missing.map((item) => (
                <li key={item} className="flex items-center gap-2">
                  <span className="bg-muted-foreground/60 h-1.5 w-1.5 rounded-full" />
                  {item}
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
