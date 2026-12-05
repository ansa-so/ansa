import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/runtime-config";

const BASE_URL = siteUrl();

// Rendered per request so the URLs come from the running container's
// DASHBOARD_URL, not from whatever the image was built with.
export const dynamic = "force-dynamic";

export default function robots(): MetadataRoute.Robots {
	return {
		rules: [
			{
				userAgent: "*",
				allow: "/",
				disallow: [
					"/api/",
					"/dashboard/",
					"/settings/",
					"/onboarding/",
					"/checkout-success/",
					"/invite/",
					"/setup-complete/",
				],
			},
		],
		sitemap: `${BASE_URL}/sitemap.xml`,
	};
}
