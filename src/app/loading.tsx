import { LoadingState } from "@/components/common/loading-state";

export default function RootLoading() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      <LoadingState label="Loading page" />
    </div>
  );
}
