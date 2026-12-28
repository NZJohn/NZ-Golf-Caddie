import { CATALOGUE, newClub, type Club } from '../src/bag/model.ts';

/** Clubs with distances, for tests that put a bag straight onto the phone. They go in the bag that `putCourse` makes. */
export const courseBag = (): Club[] =>
  ([['driver', 200], ['3w', 185], ['4h', 165], ['5i', 150], ['6i', 140], ['7i', 130], ['8i', 120], ['9i', 108], ['pw', 95], ['gw', 85], ['sw', 72], ['putter', null]] as const).map(([key, metres], i) => ({
    ...newClub('bag', CATALOGUE.find((c) => c.key === key)!, i, key, 1),
    carry: metres === null ? null : { metres, estimate: false },
  }));
