import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

type LoadingStateProps = {
  label?: string;
  lines?: number;
};

export function LoadingState({ label = "Loading", lines = 4 }: LoadingStateProps) {
  return (
    <Card aria-busy="true" aria-label={label}>
      <CardHeader className="space-y-2">
        <Skeleton className="h-5 w-40" />
        <Skeleton className="h-4 w-72 max-w-full" />
      </CardHeader>
      <CardContent className="space-y-3">
        {Array.from({ length: lines }).map((_, index) => (
          <Skeleton
            key={index}
            className={`h-4 ${index % 3 === 0 ? "w-full" : index % 3 === 1 ? "w-5/6" : "w-2/3"}`}
          />
        ))}
      </CardContent>
    </Card>
  );
}
