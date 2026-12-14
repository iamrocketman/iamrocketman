import { pool, queryOne, tx } from "@/server/db";
import { ApiError } from "@/server/errors";
import { body, route, uuid } from "@/server/route";
import { requireAdmin, requireAdminRole } from "@/server/auth";
import { audit } from "@/server/security";
import { loadAdminProperty, saveArrival, setAmenities, slugConflict, validateProperty } from "@/server/admin/properties";

export const GET = route<{ id: string }>(async (req, p) => {
  await requireAdmin(req);
  return loadAdminProperty(uuid(p.id));
});

export const PUT = route<{ id: string }>(async (req, p) => {
  const u = await requireAdmin(req);
  requireAdminRole(u);
  const id = uuid(p.id);
  const c = validateProperty(await body(req));
  await tx(async (db) => {
    // Refuse a save from an editor opened before someone else's save (e.g. an old tab), so it can't undo newer changes.
    if (c.loadedAt) {
      const cur = await db.query("SELECT 1 FROM properties WHERE id = $1 AND date_trunc('milliseconds', updated_at) > $2::timestamptz FOR UPDATE", [id, c.loadedAt]);
      if (cur.rowCount)
        throw new ApiError(409, "STALE_EDIT", "This apartment was changed in another tab or by someone else since you opened it. Reload the page, then make your change again.");
    }
    const r = await db.query(
      `UPDATE properties SET name=$2, slug=$3, status=$4, is_placeholder=$5, is_featured=$6, summary=$7, description=$8, address_line=$9, approx_location=$10,
           area=$11, city=$12, latitude=$13, longitude=$14, bedrooms=$15, beds=$16, bathrooms=$17, max_guests=$18, nightly_price=$19, cleaning_fee=$20,
           min_nights=$21, max_nights=$22, check_in_time=$23, check_out_time=$24, house_rules=$25, sort_order=$26, size_sqft=$27
       WHERE id = $1`,
      [id, c.name, c.slug, c.status, c.isPlaceholder, c.isFeatured, c.summary, c.description, c.addressLine, c.approxLocation, c.area, c.city,
        c.latitude, c.longitude, c.bedrooms, c.beds, c.bathrooms, c.maxGuests, c.nightlyPrice, c.cleaningFee, c.minNights, c.maxNights,
        c.checkInTime, c.checkOutTime, c.rules, c.sortOrder, c.sizeSqft]).catch((e) => { throw slugConflict(e); });
    if (!r.rowCount) throw ApiError.notFound("Property");
    if (c.amenityIds) await setAmenities(db, id, c.amenityIds);
    await saveArrival(db, id, c.arrival);
  });
  await audit(u.id, "property.updated", "Property", id, null, null);
  return loadAdminProperty(id);
});

export const DELETE = route<{ id: string }>(async (req, p) => {
  const u = await requireAdmin(req);
  requireAdminRole(u);
  const id = uuid(p.id);
  const { n } = (await queryOne<{ n: number }>("SELECT count(*) AS n FROM bookings WHERE property_id = $1", [id]))!;
  if (n > 0) throw new ApiError(409, "IN_USE", "This property has bookings. Set its status to Inactive instead of deleting it.");
  const r = await pool().query("DELETE FROM properties WHERE id = $1", [id]);
  if (!r.rowCount) throw ApiError.notFound("Property");
  await audit(u.id, "property.deleted", "Property", id, null, null);
  return new Response(null, { status: 204 });
});
