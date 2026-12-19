import { notFound } from "next/navigation";
import Viewer from "@/components/Viewer";
import { getProject } from "@/lib/projects";

export const dynamic = "force-dynamic";

export default async function ViewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const project = await getProject(id);
  if (!project) notFound();
  return <Viewer project={project} />;
}
