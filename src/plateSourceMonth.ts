import { missingInvoiceGaps, tripOwnerCutoffYm } from './incomingHakedis';
import { supabase } from './supabase';

/** Bir önceki ayda hâlâ kesilmemiş fatura var mı. Okunamazsa açık sayılır. */
export async function previousMonthInvoicesOpen() {
  const prev = tripOwnerCutoffYm();
  try {
    const [incoming, rentals, trips, plates, fleet, belge] = await Promise.all([
      supabase.from('incoming_hakedis').select('year_month, contractor_name, gross_amount').eq('year_month', prev),
      supabase.from('rental_settlements').select('*').eq('year_month', prev),
      supabase.from('trip_settlements').select('year_month, plate, contractor_name, total_amount').eq('year_month', prev),
      supabase.from('trip_fleet_plates').select('plate, contractor_name, is_active'),
      supabase.from('fleet_vehicles').select('plate, contractor_name, is_active, muavin_fee'),
      supabase.from('plate_rentals').select('plate, contractor_name')
    ]);
    if (incoming.error || rentals.error || trips.error) return true;
    const report = missingInvoiceGaps(
      prev,
      rentals.data || [],
      trips.data || [],
      plates.data || [],
      belge.data || [],
      incoming.data || [],
      fleet.data || [],
      undefined,
      false
    );
    return report.groups.length > 0;
  } catch {
    return true;
  }
}
