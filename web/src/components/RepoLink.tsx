import { REPO_PUBLIC } from "@/lib/prelaunch";

/** A link into TacForge's GitHub repository. While the repository is private (REPO_PUBLIC unset) it is plain text, so no visitor hits a 404. */
export function RepoLink({ href, children }: { href: string; children: React.ReactNode }) {
  return REPO_PUBLIC ? <a href={href}>{children}</a> : <span>{children} <span className="mute">(published when the repository opens)</span></span>;
}
