import { ApiError } from "@/server/errors";
import { route } from "@/server/route";

// Any /api path without its own handler: the API's JSON 404 (not the site's HTML page).
const notFound = route<{ path: string[] }>(async () => {
  throw new ApiError(404, "NOT_FOUND", "Not found");
});
export { notFound as GET, notFound as POST, notFound as PUT, notFound as PATCH, notFound as DELETE };
