import { AlertCircle, CheckCircle2 } from "lucide-react";

type FormMessageProps = {
  type: "error" | "success";
  message: string;
};

export function FormMessage({ type, message }: FormMessageProps) {
  const isError = type === "error";
  const Icon = isError ? AlertCircle : CheckCircle2;

  return (
    <div
      role={isError ? "alert" : "status"}
      className={`flex items-start gap-2 rounded-lg border p-3 text-sm ${
        isError
          ? "border-destructive/30 bg-destructive/5 text-destructive"
          : "border-emerald-500/30 bg-emerald-500/5 text-emerald-700 dark:text-emerald-300"
      }`}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <p>{message}</p>
    </div>
  );
}
