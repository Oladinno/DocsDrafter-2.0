export default function Loading() {
  return (
    <div className="mx-auto w-full max-w-7xl animate-pulse space-y-6 p-4 sm:p-6">
      <div className="h-8 w-48 rounded-lg bg-line/70" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="h-24 rounded-xl bg-line/60" />
        <div className="h-24 rounded-xl bg-line/60" />
        <div className="h-24 rounded-xl bg-line/60" />
      </div>
      <div className="h-64 rounded-xl bg-line/50" />
    </div>
  );
}
