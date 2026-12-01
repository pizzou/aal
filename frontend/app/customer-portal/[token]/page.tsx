import { redirect } from "next/navigation";

export default async function LegacyCustomerPortalRoute({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  redirect(`/track/${encodeURIComponent(token)}`);
}
