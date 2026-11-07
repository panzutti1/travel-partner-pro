// One icon per amenity key (lucide). Used by the hotel page, the hotel editor and the offer sheets.
import {
  Accessibility, AirVent, Anchor, ArrowUpDown, Baby, BadgeCheck, Bath, Beer, Bike, Binoculars, Briefcase,
  Bus, Cake, Car, CigaretteOff, Coffee, Compass, ConciergeBell, Croissant, ChefHat, Droplets, Dumbbell,
  Eye, Fan, Fish, Flame, Flower2, Footprints, Gamepad2, Gem, GlassWater, Heater, IceCream, Laptop, Lamp,
  LockKeyhole, Martini, Mic, Mountain, Music, Newspaper, PartyPopper, PawPrint, Phone, Pill, Pizza,
  Presentation, Refrigerator, Sailboat, Salad, Shirt, Shell, ShowerHead, Smile, Snowflake, Sofa, Soup, Sparkles,
  Stethoscope, Store, Sun, Sunset, Thermometer, Trees, Trophy, Tv, Umbrella, Users, Utensils, UtensilsCrossed,
  Waves, Wifi, Wind, Wine, Zap, DoorOpen, Navigation, type LucideIcon,
} from "lucide-react";

export const AMENITY_ICON: Record<string, LucideIcon> = {
  // basics
  wifi: Wifi, ac: AirVent, heating: Heater, parking: Car, elevator: ArrowUpDown, reception_24h: ConciergeBell,
  nonsmoking: CigaretteOff, accessible: Accessibility, ev_charging: Zap, pets: PawPrint, luggage: Briefcase,
  concierge: BadgeCheck,
  // sea & pools
  beach: Umbrella, sea_view: Eye, pool: Waves, heated_pool: Thermometer, kids_pool: Droplets, aqua_park: Sailboat,
  diving: Fish, snorkeling: Shell, private_pier: Anchor, water_sports: Sailboat, jacuzzi: Bath, sunset_view: Sunset,
  // food & drink
  restaurant: UtensilsCrossed, buffet: Utensils, cafe: Coffee, bar: Wine, room_service: ConciergeBell, dry: GlassWater,
  all_inclusive: ChefHat, breakfast: Croissant, a_la_carte: Salad, pool_bar: Martini, kids_menu: IceCream,
  bbq: Flame, pastry: Cake, pizza: Pizza, local_cuisine: Soup, beer: Beer,
  // family
  family_rooms: Users, kids_club: Smile, playground: Gamepad2, animation: PartyPopper, babysitting: Baby,
  teens_club: Gamepad2, baby_cot: Baby,
  // wellness & sport
  gym: Dumbbell, spa: Flower2, sauna: Flame, garden: Trees, sports: Trophy, hammam: Droplets, massage: Sparkles,
  yoga: Flower2, bike_rental: Bike, walking: Footprints, steam_room: Thermometer, hiking: Mountain,
  // entertainment
  nightclub: Music, live_music: Mic, shows: PartyPopper, game_room: Gamepad2, library: Newspaper,
  // services
  airport_shuttle: Bus, laundry: Shirt, meeting_rooms: Presentation, shops: Store, excursions: Compass,
  doctor: Stethoscope, pharmacy: Pill, business_center: Laptop, car_rental: Car, tour_desk: Binoculars,
  safe_reception: LockKeyhole, wedding: Gem, ironing: Shirt,
  // in the room
  tv: Tv, minibar: Refrigerator, safe: LockKeyhole, balcony: DoorOpen, kettle: Coffee, hairdryer: Wind,
  shower: ShowerHead, bathtub: Bath, room_fan: Fan, sofa: Sofa, desk: Lamp, phone: Phone, connecting: DoorOpen,
  terrace: Sun, snow: Snowflake, view_room: Navigation,
};
