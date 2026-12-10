import Armchair from '@lucide/svelte/icons/armchair';
import Baby from '@lucide/svelte/icons/baby';
import Banknote from '@lucide/svelte/icons/banknote';
import Bike from '@lucide/svelte/icons/bike';
import Bus from '@lucide/svelte/icons/bus';
import Car from '@lucide/svelte/icons/car';
import CarTaxiFront from '@lucide/svelte/icons/car-taxi-front';
import Cat from '@lucide/svelte/icons/cat';
import Clapperboard from '@lucide/svelte/icons/clapperboard';
import CupSoda from '@lucide/svelte/icons/cup-soda';
import Dices from '@lucide/svelte/icons/dices';
import Dumbbell from '@lucide/svelte/icons/dumbbell';
import Eraser from '@lucide/svelte/icons/eraser';
import FerrisWheel from '@lucide/svelte/icons/ferris-wheel';
import Fuel from '@lucide/svelte/icons/fuel';
import Gift from '@lucide/svelte/icons/gift';
import HandHelping from '@lucide/svelte/icons/hand-helping';
import House from '@lucide/svelte/icons/house';
import Hotel from '@lucide/svelte/icons/hotel';
import Lamp from '@lucide/svelte/icons/lamp';
import Landmark from '@lucide/svelte/icons/landmark';
import LibraryBig from '@lucide/svelte/icons/library-big';
import Martini from '@lucide/svelte/icons/martini';
import Music from '@lucide/svelte/icons/music';
import ParkingMeter from '@lucide/svelte/icons/parking-meter';
import Phone from '@lucide/svelte/icons/phone';
import PiggyBank from '@lucide/svelte/icons/piggy-bank';
import Plane from '@lucide/svelte/icons/plane';
import Plug from '@lucide/svelte/icons/plug';
import PlugZap from '@lucide/svelte/icons/plug-zap';
import Shirt from '@lucide/svelte/icons/shirt';
import ShoppingCart from '@lucide/svelte/icons/shopping-cart';
import Stethoscope from '@lucide/svelte/icons/stethoscope';
import ThermometerSun from '@lucide/svelte/icons/thermometer-sun';
import Train from '@lucide/svelte/icons/train';
import Trash from '@lucide/svelte/icons/trash';
import Utensils from '@lucide/svelte/icons/utensils';
import Wine from '@lucide/svelte/icons/wine';
import Wrench from '@lucide/svelte/icons/wrench';
import type { Component } from 'svelte';

/** Spliit's category icons, keyed by `categories.key` (`<grouping slug>.<name slug>`). */
const ICONS: Record<string, Component> = {
	'uncategorized.general': Banknote,
	'uncategorized.payment': Banknote,
	'entertainment.entertainment': FerrisWheel,
	'entertainment.games': Dices,
	'entertainment.movies': Clapperboard,
	'entertainment.music': Music,
	'entertainment.sports': Dumbbell,
	'food-and-drink.food-and-drink': Utensils,
	'food-and-drink.dining-out': Martini,
	'food-and-drink.groceries': ShoppingCart,
	'food-and-drink.liquor': Wine,
	'home.home': House,
	'home.electronics': Plug,
	'home.furniture': Armchair,
	'home.household-supplies': Lamp,
	'home.maintenance': Wrench,
	'home.mortgage': Landmark,
	'home.pets': Cat,
	'home.rent': PiggyBank,
	'home.services': Wrench,
	'life.childcare': Baby,
	'life.clothing': Shirt,
	'life.donation': HandHelping,
	'life.education': LibraryBig,
	'life.gifts': Gift,
	'life.insurance': Landmark,
	'life.medical-expenses': Stethoscope,
	'life.taxes': Banknote,
	'transportation.transportation': Bus,
	'transportation.bicycle': Bike,
	'transportation.bus-train': Train,
	'transportation.car': Car,
	'transportation.gas-fuel': Fuel,
	'transportation.hotel': Hotel,
	'transportation.parking': ParkingMeter,
	'transportation.plane': Plane,
	'transportation.taxi': CarTaxiFront,
	'utilities.utilities': Banknote,
	'utilities.cleaning': Eraser,
	'utilities.electricity': PlugZap,
	'utilities.heat-gas': ThermometerSun,
	'utilities.trash': Trash,
	'utilities.tv-phone-internet': Phone,
	'utilities.water': CupSoda
};

export const CATEGORY_ICON_KEYS = Object.keys(ICONS);

/** The icon for a category key; an unknown or missing category gets the generic banknote. */
export function categoryIcon(key: string | undefined): Component {
	return (key && ICONS[key]) || Banknote;
}
