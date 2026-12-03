import type { FoodItem } from './types';

/**
 * Starter foods measured per listed serving. Energy is in kcal and macros are in grams.
 * Numeric source IDs are USDA FoodData Central SR Legacy or FNDDS records.
 * https://fdc.nal.usda.gov/download-datasets/
 */
export const STARTER_FOODS: readonly FoodItem[] = [
  {
    id: 'egg', name: 'Hard-boiled egg', servingLabel: '1 large (50 g)',
    category: 'Protein', calories: 78, protein: 6.3, carbs: 0.6, fat: 5.3,
  }, // FDC 173424
  {
    id: 'egg-white', name: 'Egg white', servingLabel: '1 large (33 g)',
    category: 'Protein', calories: 17, protein: 3.6, carbs: 0.2, fat: 0.1,
  }, // FDC 172183
  {
    id: 'chicken-breast', name: 'Roasted chicken breast, skinless', servingLabel: '100 g cooked',
    category: 'Protein', calories: 165, protein: 31, carbs: 0, fat: 3.6,
  }, // FDC 171477
  {
    id: 'chicken-thigh', name: 'Roasted chicken thigh, skinless', servingLabel: '100 g cooked',
    category: 'Protein', calories: 179, protein: 24.8, carbs: 0, fat: 8.2,
  }, // FDC 172388
  {
    id: 'turkey-breast', name: 'Roasted turkey breast', servingLabel: '3 oz cooked (85 g)',
    category: 'Protein', calories: 125, protein: 25.6, carbs: 0, fat: 1.8,
  }, // FDC 171496
  {
    id: 'sirloin-steak', name: 'Broiled sirloin steak, lean', servingLabel: '3 oz cooked (85 g)',
    category: 'Protein', calories: 156, protein: 26, carbs: 0, fat: 4.9,
  }, // FDC 168634
  {
    id: 'salmon', name: 'Cooked Atlantic salmon', servingLabel: '3 oz cooked (85 g)',
    category: 'Protein', calories: 175, protein: 18.8, carbs: 0, fat: 10.5,
  }, // FDC 175168
  {
    id: 'canned-tuna', name: 'Light tuna, canned in water', servingLabel: '3 oz drained (85 g)',
    category: 'Protein', calories: 73, protein: 16.5, carbs: 0, fat: 0.8,
  }, // FDC 173709
  {
    id: 'shrimp', name: 'Cooked shrimp', servingLabel: '3 oz cooked (85 g)',
    category: 'Protein', calories: 101, protein: 19.4, carbs: 1.3, fat: 1.4,
  }, // FDC 171971
  {
    id: 'tofu', name: 'Firm tofu', servingLabel: '100 g',
    category: 'Protein', calories: 144, protein: 17.3, carbs: 2.8, fat: 8.7,
  }, // FDC 172475
  {
    id: 'tempeh', name: 'Tempeh', servingLabel: '100 g',
    category: 'Protein', calories: 192, protein: 20.3, carbs: 7.6, fat: 10.8,
  }, // FDC 174272
  // Optimum Nutrition Double Rich Chocolate label, NIH Dietary Supplement Label Database.
  // https://api.ods.od.nih.gov/dsld/s3/pdf/41102.pdf
  {
    id: 'whey-protein', name: 'Whey protein powder, chocolate', servingLabel: '1 scoop (30.4 g)',
    category: 'Protein', calories: 120, protein: 24, carbs: 3, fat: 1,
  },

  {
    id: 'greek-yogurt', name: 'Plain Greek yogurt, whole milk', servingLabel: '170 g',
    category: 'Dairy', calories: 165, protein: 15.3, carbs: 6.8, fat: 8.5,
  }, // FDC 171304
  {
    id: 'cottage-cheese', name: 'Cottage cheese, 2% milkfat', servingLabel: '1/2 cup (113 g)',
    category: 'Dairy', calories: 92, protein: 11.8, carbs: 5.4, fat: 2.6,
  }, // FDC 172182
  // Dairy Farmers of Canada, Power Up!, p. 45.
  // https://dairyfarmersofcanada.ca/sites/default/files/2019-07/Product_Cards_2018%20-%20FINAL.pdf#page=45
  {
    id: 'paneer', name: 'Paneer', servingLabel: '30 g',
    category: 'Dairy', calories: 90, protein: 6, carbs: 1, fat: 7,
  },
  {
    id: 'whole-milk', name: 'Whole milk', servingLabel: '1 cup (244 g)',
    category: 'Dairy', calories: 149, protein: 7.7, carbs: 11.7, fat: 7.9,
  }, // FDC 171265
  {
    id: 'reduced-fat-milk', name: '2% milk', servingLabel: '1 cup (244 g)',
    category: 'Dairy', calories: 122, protein: 8.1, carbs: 11.7, fat: 4.8,
  }, // FDC 171267
  {
    id: 'cheddar', name: 'Cheddar cheese', servingLabel: '28 g',
    category: 'Dairy', calories: 113, protein: 6.4, carbs: 0.9, fat: 9.3,
  }, // FDC 173414
  {
    id: 'mozzarella', name: 'Whole-milk mozzarella', servingLabel: '28 g',
    category: 'Dairy', calories: 84, protein: 6.2, carbs: 0.7, fat: 6.2,
  }, // FDC 170845

  {
    id: 'rolled-oats', name: 'Rolled oats, dry', servingLabel: '40 g dry',
    category: 'Grains', calories: 152, protein: 5.3, carbs: 27.1, fat: 2.6,
  }, // FDC 173904
  {
    id: 'oatmeal', name: 'Oatmeal cooked in water', servingLabel: '1 cup (234 g)',
    category: 'Grains', calories: 166, protein: 5.9, carbs: 28.1, fat: 3.6,
  }, // FDC 173905
  {
    id: 'white-rice', name: 'Cooked white rice', servingLabel: '1 cup (158 g)',
    category: 'Grains', calories: 205, protein: 4.3, carbs: 44.5, fat: 0.4,
  }, // FDC 168878
  {
    id: 'brown-rice', name: 'Cooked brown rice', servingLabel: '1 cup (195 g)',
    category: 'Grains', calories: 218, protein: 4.5, carbs: 45.8, fat: 1.6,
  }, // FDC 168875
  {
    id: 'quinoa', name: 'Cooked quinoa', servingLabel: '1 cup (185 g)',
    category: 'Grains', calories: 222, protein: 8.1, carbs: 39.4, fat: 3.6,
  }, // FDC 168917
  {
    id: 'spaghetti', name: 'Cooked spaghetti', servingLabel: '1 cup, loosely packed (124 g)',
    category: 'Grains', calories: 196, protein: 7.2, carbs: 38.3, fat: 1.2,
  }, // FDC 169737
  {
    id: 'whole-wheat-bread', name: 'Whole-wheat bread', servingLabel: '1 slice (32 g)',
    category: 'Grains', calories: 81, protein: 4, carbs: 13.7, fat: 1.1,
  }, // FDC 172688
  {
    id: 'white-bread', name: 'White bread', servingLabel: '1 slice (29 g)',
    category: 'Grains', calories: 77, protein: 2.6, carbs: 14.3, fat: 1,
  }, // FDC 174924
  {
    id: 'roti', name: 'Whole-wheat roti', servingLabel: '1 roti (43 g)',
    category: 'Grains', calories: 129, protein: 3.4, carbs: 19.8, fat: 4,
  }, // FDC 174075

  {
    id: 'dal', name: 'Dal', servingLabel: '1 cup (240 g)',
    category: 'Legumes', calories: 348, protein: 20.6, carbs: 46, fat: 10.3,
  }, // FDC 2707427
  {
    id: 'lentils', name: 'Boiled lentils', servingLabel: '100 g cooked',
    category: 'Legumes', calories: 116, protein: 9, carbs: 20.1, fat: 0.4,
  }, // FDC 172421
  {
    id: 'chickpeas', name: 'Cooked chickpeas', servingLabel: '1/2 cup (82 g)',
    category: 'Legumes', calories: 134, protein: 7.3, carbs: 22.5, fat: 2.1,
  }, // FDC 173757
  {
    id: 'black-beans', name: 'Cooked black beans', servingLabel: '1/2 cup (86 g)',
    category: 'Legumes', calories: 114, protein: 7.6, carbs: 20.4, fat: 0.5,
  }, // FDC 173735
  {
    id: 'edamame', name: 'Cooked edamame, shelled', servingLabel: '100 g cooked',
    category: 'Legumes', calories: 121, protein: 11.9, carbs: 8.9, fat: 5.2,
  }, // FDC 168411

  {
    id: 'banana', name: 'Banana', servingLabel: '1 medium, peeled (118 g)',
    category: 'Fruit', calories: 105, protein: 1.3, carbs: 27, fat: 0.4,
  }, // FDC 173944
  {
    id: 'apple', name: 'Apple, with skin', servingLabel: '1 medium (182 g)',
    category: 'Fruit', calories: 95, protein: 0.5, carbs: 25.1, fat: 0.3,
  }, // FDC 171688
  {
    id: 'clementine', name: 'Clementine', servingLabel: '1 fruit, peeled (74 g)',
    category: 'Fruit', calories: 35, protein: 0.6, carbs: 8.9, fat: 0.1,
  }, // FDC 168195
  {
    id: 'avocado', name: 'Avocado', servingLabel: '50 g flesh',
    category: 'Fruit', calories: 80, protein: 1, carbs: 4.3, fat: 7.3,
  }, // FDC 171705
  {
    id: 'blueberries', name: 'Blueberries', servingLabel: '1 cup (148 g)',
    category: 'Fruit', calories: 84, protein: 1.1, carbs: 21.4, fat: 0.5,
  }, // FDC 171711
  {
    id: 'strawberries', name: 'Strawberries', servingLabel: '100 g',
    category: 'Fruit', calories: 32, protein: 0.7, carbs: 7.7, fat: 0.3,
  }, // FDC 167762
  {
    id: 'mango', name: 'Mango', servingLabel: '100 g flesh',
    category: 'Fruit', calories: 60, protein: 0.8, carbs: 15, fat: 0.4,
  }, // FDC 169910
  {
    id: 'grapes', name: 'Red or green grapes', servingLabel: '100 g',
    category: 'Fruit', calories: 69, protein: 0.7, carbs: 18.1, fat: 0.2,
  }, // FDC 174683

  {
    id: 'sweet-potato', name: 'Baked sweet potato', servingLabel: '100 g baked flesh',
    category: 'Vegetables', calories: 90, protein: 2, carbs: 20.7, fat: 0.2,
  }, // FDC 168483
  {
    id: 'broccoli', name: 'Boiled broccoli', servingLabel: '1/2 cup, chopped (78 g)',
    category: 'Vegetables', calories: 27, protein: 1.9, carbs: 5.6, fat: 0.3,
  }, // FDC 169967
  {
    id: 'spinach', name: 'Raw spinach', servingLabel: '1 cup (30 g)',
    category: 'Vegetables', calories: 7, protein: 0.9, carbs: 1.1, fat: 0.1,
  }, // FDC 168462
  {
    id: 'cucumber', name: 'Cucumber, with peel', servingLabel: '1/2 cup, sliced (52 g)',
    category: 'Vegetables', calories: 8, protein: 0.3, carbs: 1.9, fat: 0.1,
  }, // FDC 168409
  {
    id: 'tomato', name: 'Tomato', servingLabel: '100 g',
    category: 'Vegetables', calories: 18, protein: 0.9, carbs: 3.9, fat: 0.2,
  }, // FDC 170457
  {
    id: 'carrots', name: 'Raw carrots', servingLabel: '100 g',
    category: 'Vegetables', calories: 41, protein: 0.9, carbs: 9.6, fat: 0.2,
  }, // FDC 170393

  {
    id: 'almonds', name: 'Almonds', servingLabel: '28 g',
    category: 'Nuts and seeds', calories: 162, protein: 5.9, carbs: 6, fat: 14,
  }, // FDC 170567
  {
    id: 'peanut-butter', name: 'Smooth peanut butter', servingLabel: '2 tbsp (32 g)',
    category: 'Nuts and seeds', calories: 191, protein: 7.1, carbs: 7.1, fat: 16.4,
  }, // FDC 174266
  {
    id: 'peanuts', name: 'Dry-roasted peanuts, unsalted', servingLabel: '28 g',
    category: 'Nuts and seeds', calories: 164, protein: 6.8, carbs: 6, fat: 13.9,
  }, // FDC 173806
  {
    id: 'pistachios', name: 'Pistachios, shelled', servingLabel: '28 g',
    category: 'Nuts and seeds', calories: 157, protein: 5.6, carbs: 7.6, fat: 12.7,
  }, // FDC 170184
  {
    id: 'chia-seeds', name: 'Chia seeds', servingLabel: '15 g',
    category: 'Nuts and seeds', calories: 73, protein: 2.5, carbs: 6.3, fat: 4.6,
  }, // FDC 170554
  {
    id: 'pumpkin-seeds', name: 'Pumpkin seed kernels', servingLabel: '28 g',
    category: 'Nuts and seeds', calories: 157, protein: 8.5, carbs: 3, fat: 13.7,
  }, // FDC 170556
  {
    id: 'tahini', name: 'Tahini', servingLabel: '1 tbsp (15 g)',
    category: 'Nuts and seeds', calories: 89, protein: 2.6, carbs: 3.2, fat: 8.1,
  }, // FDC 170189

  {
    id: 'olive-oil', name: 'Olive oil', servingLabel: '1 tbsp (13.5 g)',
    category: 'Oils and spreads', calories: 119, protein: 0, carbs: 0, fat: 13.5,
  }, // FDC 171413
  {
    id: 'coconut-oil', name: 'Coconut oil', servingLabel: '1 tbsp (13.6 g)',
    category: 'Oils and spreads', calories: 121, protein: 0, carbs: 0, fat: 13.5,
  }, // FDC 171412
  {
    id: 'honey', name: 'Honey', servingLabel: '1 tbsp (21 g)',
    category: 'Oils and spreads', calories: 64, protein: 0.1, carbs: 17.3, fat: 0,
  }, // FDC 169640

  {
    id: 'coffee', name: 'Brewed black coffee', servingLabel: '1 cup (237 g)',
    category: 'Beverages', calories: 2, protein: 0.3, carbs: 0, fat: 0,
  }, // FDC 171890
  {
    id: 'green-tea', name: 'Brewed green tea, unsweetened', servingLabel: '1 cup (245 g)',
    category: 'Beverages', calories: 2, protein: 0.5, carbs: 0, fat: 0,
  }, // FDC 171917
  {
    id: 'orange-juice', name: 'Orange juice, fresh', servingLabel: '1 cup (248 g)',
    category: 'Beverages', calories: 112, protein: 1.7, carbs: 25.8, fat: 0.5,
  }, // FDC 169098

  {
    id: 'dark-chocolate', name: 'Dark chocolate, 60–69% cacao', servingLabel: '28 g',
    category: 'Snacks', calories: 162, protein: 1.7, carbs: 14.7, fat: 10.7,
  }, // FDC 170272
];
