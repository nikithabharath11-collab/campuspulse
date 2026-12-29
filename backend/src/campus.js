'use strict';

// Display names below are taken from public VIT pages. Internal ids stay stable
// so the live DynamoDB table can be updated in place.
// Sources are listed in README.md.

const BLOCKS = [
  { id: 'A', name: 'MH-A Albert Einstein', shortName: 'MH-A', wing: 'mens' },
  { id: 'B', name: 'MH-B Swami Vivekananda', shortName: 'MH-B', wing: 'mens' },
  { id: 'C', name: 'MH-C Rabindranath Tagore', shortName: 'MH-C', wing: 'mens' },
  { id: 'D', name: 'MH-D Nelson Mandela', shortName: 'MH-D', wing: 'mens' },
  { id: 'E', name: "Ladies' Hostel A", shortName: 'LH-A', wing: 'ladies' },
  { id: 'F', name: "Ladies' Hostel B", shortName: 'LH-B', wing: 'ladies' },
  { id: 'G', name: "Ladies' Hostel C", shortName: 'LH-C', wing: 'ladies' },
  { id: 'H', name: "Ladies' Hostel D", shortName: 'LH-D', wing: 'ladies' },
];

const MESSES = [
  { id: 'north-veg', name: 'Veg Mess', cuisine: 'Vegetarian hostel mess' },
  { id: 'south-nonveg', name: 'Non-Veg Mess', cuisine: 'Non-vegetarian hostel mess' },
  { id: 'special', name: 'Special Mess', cuisine: 'Special mess plan' },
  { id: 'night-canteen', name: 'Night Canteen', cuisine: 'Late dining, 10:30 PM to 12:30 AM' },
];

const ZONES = [
  {
    id: '1f-reference',
    name: 'First Floor Reference Reading Hall',
    floor: '1',
    capacity: 80,
    ac: 'On',
    noise: 'Quiet',
    outlets: 'Shared',
    wifiHint: 'Library network',
  },
  {
    id: '2f-silent',
    name: 'Second Floor Reading Hall',
    floor: '2',
    capacity: 60,
    ac: 'On',
    noise: 'Silent',
    outlets: 'Shared',
    wifiHint: 'Library network',
  },
  {
    id: '3f-group',
    name: 'Third Floor Discussion Rooms',
    floor: '3',
    capacity: 58,
    ac: 'On',
    noise: 'Collaborative',
    outlets: 'Shared',
    wifiHint: 'Library network',
  },
  {
    id: '4f-power',
    name: 'Fourth Floor Reading Hall',
    floor: '4',
    capacity: 50,
    ac: 'On',
    noise: 'Quiet',
    outlets: 'Shared',
    wifiHint: 'Library network',
  },
  {
    id: 'reading-247',
    name: 'Sixth Floor Back Volumes',
    floor: '6',
    capacity: 40,
    ac: 'On',
    noise: 'Silent',
    outlets: 'Shared',
    wifiHint: 'Library network',
  },
];

const HOSTELS = BLOCKS.map((block) => block.name);

const YEARS = ['1', '2', '3', '4', '5'];

const CAB_DESTINATIONS = ['Katpadi Junction', 'Chennai Airport', 'Bengaluru'];

const CAMPUS_PLACES = [
  'Periyar EVR Central Library',
  'Silver Jubilee Tower',
  'Technology Tower',
  'Pearl Research Park',
  'G.D. Naidu Block',
  'Food Court',
  'GDN Canteen',
];

module.exports = {
  BLOCKS,
  MESSES,
  ZONES,
  HOSTELS,
  YEARS,
  CAB_DESTINATIONS,
  CAMPUS_PLACES,
};
