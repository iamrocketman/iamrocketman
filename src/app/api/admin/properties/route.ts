import { query } from "@/server/db";
import { tx } from "@/server/db";
import { body, json, route } from "@/server/route";
import { newToken, requireAdmin, requireAdminRole } from "@/server/auth";
import { audit } from "@/server/security";
import { loadAdminProperty, saveArrival, setAmenities, slugConflict, validateProperty } from "@/server/admin/properties";

export const GET = route(async (req) => {
  await requireAdmin(req);
  return query(
    `SELECT p.id, p.slug, p.name, p.status, p.is_placeholder AS "isPlaceholder", p.nightly_price AS "nightlyPrice", p.max_guests AS "maxGuests",
            (SELECT count(*) FROM property_images i WHERE i.property_id = p.id) AS "imageCount",
            (SELECT count(*) FROM external_calendars c WHERE c.property_id = p.id AND c.is_active) AS "calendarCount",
            (SELECT count(*) FROM external_calendars c WHERE c.property_id = p.id AND c.is_active AND c.last_error IS NOT NULL) AS "calendarsWithErrors",
            (SELECT min(c.last_success_at) FROM external_calendars c WHERE c.property_id = p.id AND c.is_active) AS "lastCalendarSuccess",
            (SELECT count(*) FROM bookings b WHERE b.property_id = p.id AND b.status IN ('PENDING_APPROVAL','AWAITING_PAYMENT','PAYMENT_SUBMITTED','CONFIRMED') AND b.check_out >= CURRENT_DATE) AS "upcomingBookings"
       FROM properties p ORDER BY p.sort_order, p.created_at`);
});

export const POST = route(async (req) => {
  const u = await requireAdmin(req);
  requireAdminRole(u);
  const c = validateProperty(await body(req));
  const id = await tx(async (db) => {
    const r = await db.query(
      `INSERT INTO properties (name, slug, status, is_placeholder, is_featured, summary, description, address_line, approx_location, area, city,
           latitude, longitude, bedrooms, beds, bathrooms, max_guests, nightly_price, cleaning_fee, min_nights, max_nights, check_in_time, check_out_time,
           house_rules, sort_order, ical_export_token, size_sqft)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27) RETURNING id`,
      [c.name, c.slug, c.status, c.isPlaceholder, c.isFeatured, c.summary, c.description, c.addressLine, c.approxLocation, c.area, c.city,
        c.latitude, c.longitude, c.bedrooms, c.beds, c.bathrooms, c.maxGuests, c.nightlyPrice, c.cleaningFee, c.minNights, c.maxNights,
        c.checkInTime, c.checkOutTime, c.rules, c.sortOrder, newToken(), c.sizeSqft]).catch((e) => { throw slugConflict(e); });
    const pid = r.rows[0].id as string;
    if (c.amenityIds) await setAmenities(db, pid, c.amenityIds);
    await saveArrival(db, pid, c.arrival);
    return pid;
  });
  await audit(u.id, "property.created", "Property", id, null, null);
  return json(await loadAdminProperty(id), { status: 201 });
});
