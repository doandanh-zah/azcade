import { useStore } from "../state/store";
export function useCreatePath() {
  return useStore((s) =>
    s.session?.role === "builder"
      ? "/studio/create"
      : "/studio/sign-in?next=create",
  );
}
export function editorPath(id: string, step = "listing") {
  return "/editor/" + step + "/" + encodeURIComponent(id);
}
