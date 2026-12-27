// This file is part of BestCraft.
// Copyright (C) 2026 Tnze
//
// BestCraft is free software: you can redistribute it and/or modify
// it under the terms of the GNU Affero General Public License as published
// by the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// BestCraft is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU Affero General Public License for more details.
//
// You should have received a copy of the GNU Affero General Public License
// along with this program.  If not, see <https://www.gnu.org/licenses/>.

use std::{
    collections::{BTreeMap, HashMap},
    env,
};

use salvo::cors;
use salvo::cors::Cors;
use salvo::hyper::Method;
use salvo::prelude::*;
use sea_orm::{Database, DatabaseConnection, FromQueryResult, entity::*, query::*};
use serde::{Deserialize, Serialize};

use app_db::{
    craft_types, item_action, item_food, item_food_effect, items, prelude::*, recipe_level_tables,
    recipes, wks_mission_recipe, wks_mission_to_do, wks_mission_unit,
};

type Result<T> = std::result::Result<T, StatusError>;

const DEFAULT_PAGE_SIZE: u64 = 100;
const MAX_PAGE_SIZE: u64 = 200;

#[derive(Deserialize, Debug)]
struct ServerConfig {
    lang: HashMap<String, LanguageConfig>,
}

#[derive(Deserialize, Debug)]
struct LanguageConfig {
    database: String,
}

#[derive(Clone)]
struct AppState {
    connections: HashMap<String, DatabaseConnection>,
}

#[tokio::main]
async fn main() {
    println!("hello, world");

    // parse configs
    let config_str = std::fs::read_to_string("config.toml").unwrap();
    let config: ServerConfig = toml::from_str(&config_str).unwrap();

    // get env vars
    dotenvy::dotenv().unwrap();
    let host = env::var("HOST").expect("HOST is not set in .env file");
    let port = env::var("PORT").expect("PORT is not set in .env file");
    let server_url = format!("{host}:{port}");

    // create post table if not exists
    let mut connections = HashMap::new();
    for (lang, lang_cfg) in config.lang.into_iter() {
        let conn = Database::connect(&lang_cfg.database).await.unwrap();
        connections.insert(lang, conn);
    }
    let state = AppState { connections };

    let cors = Cors::new()
        .allow_origin(cors::Any)
        .allow_methods([Method::GET])
        .allow_headers(vec![
            "Access-Control-Request-Method",
            "Access-Control-Allow-Origin",
            "Access-Control-Allow-Headers",
            "Access-Control-Max-Age",
        ])
        .into_handler();

    let router = Router::with_hoop(cors)
        .hoop(affix_state::inject(state))
        .push(
            Router::with_path("{lang}")
                .push(Router::with_path("recipe_level_table").get(recipe_level_table))
                .push(
                    Router::with_path("recipe_level_table_by_job_level")
                        .get(recipe_level_table_by_job_level),
                )
                .push(Router::with_path("recipe_table").get(recipe_table))
                .push(Router::with_path("recipe_info").get(recipe_info))
                .push(Router::with_path("recipes_ingredientions").get(recipes_ingredientions))
                .push(Router::with_path("recipe_collectability").get(recipe_collectability))
                .push(Router::with_path("item_info").get(item_info))
                .push(Router::with_path("craft_type").get(craft_type))
                .push(Router::with_path("medicine_table").get(medicine_table))
                .push(Router::with_path("meals_table").get(meals_table))
                .push(Router::with_path("temporary_action_info").get(temporary_action_info)),
        );
    let listener = TcpListener::new(server_url);
    let acceptor = listener.bind().await;
    Server::new(acceptor).serve(router).await;
}

#[derive(FromQueryResult, Serialize)]
struct RecipeInfo {
    id: u32,
    rlv: u32,
    item_id: u32,
    item_name: String,
    item_amount: u8,
    craft_type_id: u32,
    job: String,

    difficulty_factor: u16,
    quality_factor: u16,
    durability_factor: u16,
    material_quality_factor: u8,

    required_craftsmanship: u16,
    required_control: u16,

    can_hq: bool,
    is_expert: bool,
    recipe_notebook_list: u32,
}

// rlv: i32,
#[handler]
async fn recipe_level_table(
    req: &mut Request,
    depot: &mut Depot,
    res: &mut Response,
) -> Result<()> {
    let state = depot
        .get_typed::<AppState>()
        .map_err(|_| StatusError::internal_server_error())?;
    let lang = req.params().get::<str>("lang").unwrap();
    let conn = state
        .connections
        .get(lang)
        .ok_or_else(|| StatusError::bad_request())?;
    let rlv = req
        .query::<u32>("rlv")
        .ok_or_else(|| StatusError::bad_request())?;
    let Some(rt) = RecipeLevelTables::find_by_id(rlv)
        .one(conn)
        .await
        .map_err(|_| StatusError::internal_server_error())?
    else {
        return Err(StatusError::bad_gateway());
    };
    res.render(Json(rt));
    Ok(())
}

// job_level: i32,
#[handler]
async fn recipe_level_table_by_job_level(
    req: &mut Request,
    depot: &mut Depot,
    res: &mut Response,
) -> Result<()> {
    let state = depot
        .get_typed::<AppState>()
        .map_err(|_| StatusError::internal_server_error())?;
    let lang = req.params().get::<str>("lang").unwrap();
    let conn = state
        .connections
        .get(lang)
        .ok_or_else(|| StatusError::bad_request())?;
    let job_level = req
        .query::<u32>("job_level")
        .ok_or_else(|| StatusError::bad_request())?;
    let result = RecipeLevelTables::find()
        .filter(recipe_level_tables::Column::ClassJobLevel.eq(job_level))
        .order_by_asc(recipe_level_tables::Column::Id)
        .one(conn)
        .await
        .map_err(|_| StatusError::internal_server_error())?;
    res.render(Json(result));
    Ok(())
}

// page_id: u64,
// search_name: String,
#[handler]
async fn recipe_table(req: &mut Request, depot: &mut Depot, res: &mut Response) -> Result<()> {
    let state = depot
        .get_typed::<AppState>()
        .map_err(|_| StatusError::internal_server_error().detail("Obtain AppState error"))?;
    let lang = req.params().get::<str>("lang").unwrap();
    let conn = state
        .connections
        .get(lang)
        .ok_or_else(|| StatusError::bad_request())?;
    let page_id = req
        .query::<u64>("page_id")
        .ok_or_else(|| StatusError::bad_request().detail("Need 'page_id'"))?;
    let search_name = req
        .query::<String>("search_name")
        .ok_or_else(|| StatusError::bad_request().detail("Need 'search_name'"))?;
    let page_size = req
        .query::<u64>("page_size")
        .unwrap_or(DEFAULT_PAGE_SIZE)
        .min(MAX_PAGE_SIZE);

    let wks_ids = WksMissionRecipe::find()
        .join(
            JoinType::InnerJoin,
            wks_mission_recipe::Relation::WksMissionUnit.def(),
        )
        .filter(wks_mission_unit::Column::Name.like(&search_name))
        .all(conn)
        .await
        .map_err(|err| {
            println!("Failed to search mission recipes: {err}");
            StatusError::internal_server_error().detail("Failed to search mission recipes")
        })?
        .into_iter()
        .flat_map(|r| {
            [
                r.recipe0_id,
                r.recipe1_id,
                r.recipe2_id,
                r.recipe3_id,
                r.recipe4_id,
            ]
        })
        .flatten();

    let mut query = Recipes::find()
        .join(JoinType::InnerJoin, recipes::Relation::CraftTypes.def())
        .join(JoinType::InnerJoin, recipes::Relation::ItemResultItem.def())
        .join(
            JoinType::InnerJoin,
            recipes::Relation::RecipeLevelTables.def(),
        )
        .filter(
            items::Column::Name
                .like(&search_name)
                .or(recipes::Column::Id.is_in(wks_ids)),
        );
    if let Some(rlv) = req.query::<u32>("rlv") {
        query = query.filter(recipes::Column::RecipeLevelId.eq(rlv))
    }
    if let Some(craft_type_id) = req.query::<u32>("craft_type_id") {
        query = query.filter(recipes::Column::CraftTypeId.eq(craft_type_id))
    }
    if let Some(job_level_min) = req.query::<u32>("job_level_min") {
        query = query.filter(recipe_level_tables::Column::ClassJobLevel.gte(job_level_min))
    }
    if let Some(job_level_max) = req.query::<u32>("job_level_max") {
        query = query.filter(recipe_level_tables::Column::ClassJobLevel.lte(job_level_max))
    }
    let query = query
        .select_only()
        .column_as(recipes::Column::Id, "id")
        .column_as(recipes::Column::RecipeLevelId, "rlv")
        .column_as(items::Column::Id, "item_id")
        .column_as(items::Column::Name, "item_name")
        .column_as(recipes::Column::ItemResultAmount, "item_amount")
        .column_as(recipes::Column::CraftTypeId, "craft_type_id")
        .column_as(craft_types::Column::Name, "job")
        .column_as(recipes::Column::DifficultyFactor, "difficulty_factor")
        .column_as(recipes::Column::QualityFactor, "quality_factor")
        .column_as(recipes::Column::DurabilityFactor, "durability_factor")
        .column_as(
            recipes::Column::MaterialQualityFactor,
            "material_quality_factor",
        )
        .column_as(
            recipes::Column::RequiredCraftsmanship,
            "required_craftsmanship",
        )
        .column_as(recipes::Column::RequiredControl, "required_control")
        .column_as(recipes::Column::CanHq, "can_hq")
        .column_as(recipes::Column::IsExpert, "is_expert")
        .column_as(recipes::Column::RecipeNotebookList, "recipe_notebook_list")
        .order_by(recipes::Column::Id, Order::Asc);
    let paginate = query.into_model::<RecipeInfo>().paginate(conn, page_size);

    let p = paginate.num_pages().await.map_err(|err| {
        println!("Failed to get total page numbers: {err}");
        StatusError::internal_server_error().detail("Failed to get total page numbers")
    })?;
    let data = paginate.fetch_page(page_id).await.map_err(|err| {
        println!("Failed to get recipe data: {err}");
        StatusError::internal_server_error().detail("Failed to get recipe data")
    })?;

    #[derive(Serialize)]
    struct Resp {
        data: Vec<RecipeInfo>,
        p: u64,
    }
    res.render(Json(Resp { data, p }));
    Ok(())
}

#[handler]
async fn craft_type(req: &mut Request, depot: &mut Depot, res: &mut Response) -> Result<()> {
    let state = depot
        .get_typed::<AppState>()
        .map_err(|_| StatusError::internal_server_error())?;
    let lang = req.params().get::<str>("lang").unwrap();
    let conn = state
        .connections
        .get(lang)
        .ok_or_else(|| StatusError::bad_request())?;
    let query = CraftTypes::find()
        .column_as(craft_types::Column::Id, "id")
        .column_as(craft_types::Column::Name, "name")
        .order_by(craft_types::Column::Id, Order::Asc);
    let result = query
        .into_model::<craft_types::Model>()
        .all(conn)
        .await
        .map_err(|err| {
            println!("Failed to get craft type list: {err}");
            StatusError::internal_server_error().detail("Failed to get craft type list")
        })?;
    res.render(Json(result));
    Ok(())
}

// recipe_id: u32,
#[handler]
async fn recipes_ingredientions(
    req: &mut Request,
    depot: &mut Depot,
    res: &mut Response,
) -> Result<()> {
    let state = depot
        .get_typed::<AppState>()
        .map_err(|_| StatusError::internal_server_error())?;
    let lang = req.params().get::<str>("lang").unwrap();
    let conn = state
        .connections
        .get(lang)
        .ok_or_else(|| StatusError::bad_request())?;
    let recipe_id = req
        .query::<u32>("recipe_id")
        .ok_or_else(|| StatusError::bad_request())?;

    let recipe = Recipes::find_by_id(recipe_id)
        .one(conn)
        .await
        .map_err(|_| StatusError::internal_server_error())?
        .ok_or_else(|| StatusError::bad_request().detail("Recipe not found"))?;
    let ingredients = [
        (recipe.ingredient0, recipe.ingredient_amount0),
        (recipe.ingredient1, recipe.ingredient_amount1),
        (recipe.ingredient2, recipe.ingredient_amount2),
        (recipe.ingredient3, recipe.ingredient_amount3),
        (recipe.ingredient4, recipe.ingredient_amount4),
        (recipe.ingredient5, recipe.ingredient_amount5),
        (recipe.ingredient6, recipe.ingredient_amount6),
        (recipe.ingredient7, recipe.ingredient_amount7),
    ];
    let mut needs = BTreeMap::new();
    for (id, amount) in ingredients {
        if id != 0 {
            needs
                .entry(id)
                .and_modify(|e| *e += amount)
                .or_insert(amount);
        }
    }
    let result: Vec<_> = needs.into_iter().collect();
    res.render(Json(result));
    Ok(())
}

// support both single recipe_id and comma-separated recipe_ids
#[handler]
async fn recipe_info(req: &mut Request, depot: &mut Depot, res: &mut Response) -> Result<()> {
    let state = depot
        .get_typed::<AppState>()
        .map_err(|_| StatusError::internal_server_error().detail("Obtain AppState error"))?;
    let lang = req.params().get::<str>("lang").unwrap();
    let conn = state
        .connections
        .get(lang)
        .ok_or_else(|| StatusError::bad_request())?;

    let recipe_ids: Vec<u32> = if let Some(recipe_ids_str) = req.query::<String>("recipe_ids") {
        recipe_ids_str
            .split(',')
            .filter_map(|s| s.trim().parse::<u32>().ok())
            .collect()
    } else if let Some(recipe_id) = req.query::<u32>("recipe_id") {
        vec![recipe_id]
    } else {
        return Err(StatusError::bad_request().detail("Need 'recipe_id' or 'recipe_ids'"));
    };

    if recipe_ids.is_empty() {
        res.render(Json(Vec::<RecipeInfo>::new()));
        return Ok(());
    }

    // query for both single and multiple IDs
    let results = Recipes::find()
        .filter(recipes::Column::Id.is_in(recipe_ids.clone()))
        .join(JoinType::InnerJoin, recipes::Relation::CraftTypes.def())
        .join(JoinType::InnerJoin, recipes::Relation::ItemResultItem.def())
        .join(
            JoinType::InnerJoin,
            recipes::Relation::RecipeLevelTables.def(),
        )
        .select_only()
        .column_as(recipes::Column::Id, "id")
        .column_as(recipes::Column::RecipeLevelId, "rlv")
        .column_as(items::Column::Id, "item_id")
        .column_as(items::Column::Name, "item_name")
        .column_as(recipes::Column::ItemResultAmount, "item_amount")
        .column_as(recipes::Column::CraftTypeId, "craft_type_id")
        .column_as(craft_types::Column::Name, "job")
        .column_as(recipes::Column::DifficultyFactor, "difficulty_factor")
        .column_as(recipes::Column::QualityFactor, "quality_factor")
        .column_as(recipes::Column::DurabilityFactor, "durability_factor")
        .column_as(
            recipes::Column::MaterialQualityFactor,
            "material_quality_factor",
        )
        .column_as(
            recipes::Column::RequiredCraftsmanship,
            "required_craftsmanship",
        )
        .column_as(recipes::Column::RequiredControl, "required_control")
        .column_as(recipes::Column::CanHq, "can_hq")
        .column_as(recipes::Column::IsExpert, "is_expert")
        .column_as(recipes::Column::RecipeNotebookList, "recipe_notebook_list")
        .into_model::<RecipeInfo>()
        .all(conn)
        .await
        .map_err(|e| {
            println!("recipe_info error: {e:?}");
            StatusError::internal_server_error()
        })?;

    // Return single object if only one ID was requested via recipe_id parameter
    if recipe_ids.len() == 1 && req.query::<u32>("recipe_id").is_some() {
        let result = results
            .into_iter()
            .next()
            .ok_or_else(|| StatusError::bad_request().detail("Recipe not found"))?;
        res.render(Json(result));
    } else {
        res.render(Json(results));
    }
    Ok(())
}

#[handler]
async fn recipe_collectability(
    req: &mut Request,
    depot: &mut Depot,
    res: &mut Response,
) -> Result<()> {
    let state = depot
        .get_typed::<AppState>()
        .map_err(|_| StatusError::internal_server_error().detail("Obtain AppState error"))?;
    let lang = req.params().get::<str>("lang").unwrap();
    let conn = state
        .connections
        .get(lang)
        .ok_or_else(|| StatusError::bad_request())?;
    let recipe_id = req
        .query::<u32>("recipe_id")
        .ok_or_else(|| StatusError::bad_request().detail("Need 'recipe_id'"))?;
    let result = CollectablesShopRefine::find()
        .reverse_join(Recipes)
        .filter(recipes::Column::Id.eq(recipe_id))
        .one(conn)
        .await
        .map_err(|_| StatusError::internal_server_error())?;
    res.render(Json(result));
    Ok(())
}

// item_id: i32
#[handler]
async fn item_info(req: &mut Request, depot: &mut Depot, res: &mut Response) -> Result<()> {
    let state = depot
        .get_typed::<AppState>()
        .map_err(|_| StatusError::internal_server_error())?;
    let lang = req.params().get::<str>("lang").unwrap();
    let conn = state
        .connections
        .get(lang)
        .ok_or_else(|| StatusError::bad_request())?;
    let item_id = req
        .query::<u32>("item_id")
        .ok_or_else(|| StatusError::bad_request())?;
    let result = Items::find_by_id(item_id)
        .one(conn)
        .await
        .map_err(|_| StatusError::internal_server_error())?
        .ok_or_else(|| StatusError::bad_gateway())?;
    res.render(Json(result));
    Ok(())
}

#[derive(FromQueryResult, Debug)]
struct ItemFoodAction {
    name: String,
    level: u32,
    item_food_id: u16,
    #[allow(dead_code)]
    item_food_duration: u16,
}

#[derive(Default, Serialize)]
struct Enhancer {
    name: String,
    level: u32,
    is_hq: bool,

    cm: Option<i8>,
    cm_max: Option<i16>,
    ct: Option<i8>,
    ct_max: Option<i16>,
    cp: Option<i8>,
    cp_max: Option<i16>,
}

const MEDICINE_SEARCH_ID: u32 = 43;
const MEALS_SEARCH_ID: u32 = 45;

#[handler]
async fn medicine_table(req: &mut Request, depot: &mut Depot, res: &mut Response) -> Result<()> {
    let state = depot
        .get_typed::<AppState>()
        .map_err(|_| StatusError::internal_server_error())?;
    let lang = req.params().get::<str>("lang").unwrap();
    let conn = state
        .connections
        .get(lang)
        .ok_or_else(|| StatusError::bad_request())?;
    res.render(Json(query_enhancers(conn, MEDICINE_SEARCH_ID).await?));
    Ok(())
}

#[handler]
async fn meals_table(req: &mut Request, depot: &mut Depot, res: &mut Response) -> Result<()> {
    let state = depot
        .get_typed::<AppState>()
        .map_err(|_| StatusError::internal_server_error())?;
    let lang = req.params().get::<str>("lang").unwrap();
    let conn = state
        .connections
        .get(lang)
        .ok_or_else(|| StatusError::bad_request())?;
    res.render(Json(query_enhancers(conn, MEALS_SEARCH_ID).await?));
    Ok(())
}

async fn query_enhancers(conn: &DatabaseConnection, search_id: u32) -> Result<Vec<Enhancer>> {
    let crafting_item_food = ItemFood::find()
        .join(
            JoinType::InnerJoin,
            item_food::Relation::ItemFoodEffect.def(),
        )
        .select_with(ItemFoodEffect)
        .filter(item_food_effect::Column::BaseParam.is_in([11, 70, 71]))
        .all(conn)
        .await
        .map_err(|err| StatusError::internal_server_error().detail(err.to_string()))?
        .into_iter()
        .map(|(item_food, effects)| (item_food.id, effects));
    let crafting_item_food = BTreeMap::from_iter(crafting_item_food);
    let result = Items::find()
        .select_only()
        .select_column_as(items::Column::Name, "name")
        .select_column_as(items::Column::Level, "level")
        .filter(items::Column::ItemSearchCategoryId.eq(search_id))
        .join(JoinType::InnerJoin, items::Relation::ItemAction.def())
        .select_column_as(item_action::Column::Data2, "item_food_id")
        .select_column_as(item_action::Column::Data3, "item_food_duration")
        .filter(item_action::Column::Type.between(844, 846))
        .filter(item_action::Column::Data2.is_in(crafting_item_food.iter().map(|v| *v.0)))
        .into_model::<ItemFoodAction>()
        .all(conn)
        .await
        .map_err(|err| StatusError::internal_server_error().detail(err.to_string()))?;
    let result = result
        .into_iter()
        .flat_map(|item| {
            let mut enh = Enhancer {
                name: item.name.clone(),
                level: item.level,
                is_hq: false,
                ..Enhancer::default()
            };
            let mut enh_hq = Enhancer {
                name: item.name.clone(),
                level: item.level,
                is_hq: true,
                ..Enhancer::default()
            };
            for item_food in crafting_item_food
                .get(&(item.item_food_id as u32))
                .into_iter()
                .flatten()
            {
                match item_food.base_param {
                    11 => {
                        enh.cp = Some(item_food.value);
                        enh.cp_max = Some(item_food.max);
                        enh_hq.cp = Some(item_food.value_hq);
                        enh_hq.cp_max = Some(item_food.max_hq);
                    }
                    70 => {
                        enh.cm = Some(item_food.value);
                        enh.cm_max = Some(item_food.max);
                        enh_hq.cm = Some(item_food.value_hq);
                        enh_hq.cm_max = Some(item_food.max_hq);
                    }
                    71 => {
                        enh.ct = Some(item_food.value);
                        enh.ct_max = Some(item_food.max);
                        enh_hq.ct = Some(item_food.value_hq);
                        enh_hq.ct_max = Some(item_food.max_hq);
                    }
                    _ => {}
                }
            }
            [enh, enh_hq].into_iter()
        })
        .collect();
    Ok(result)
}

#[derive(Default, Serialize, FromQueryResult)]
struct TemporaryActionInfo {
    action: u32,
    count: u32,
}

// recipe_id: i32
#[handler]
async fn temporary_action_info(
    req: &mut Request,
    depot: &mut Depot,
    res: &mut Response,
) -> Result<()> {
    let state = depot
        .get_typed::<AppState>()
        .map_err(|_| StatusError::internal_server_error())?;
    let lang = req.params().get::<str>("lang").unwrap();
    let conn = state
        .connections
        .get(lang)
        .ok_or_else(|| StatusError::bad_request())?;
    let recipe_id = req
        .query::<u32>("recipe_id")
        .ok_or_else(|| StatusError::bad_request())?;
    let query = WksMissionUnit::find()
        .join(
            JoinType::InnerJoin,
            wks_mission_unit::Relation::WksMissionRecipe.def(),
        )
        .join(
            JoinType::LeftJoin,
            wks_mission_unit::Relation::WksMissionToDo3.def(),
        )
        .filter(
            wks_mission_recipe::Column::Recipe0Id
                .eq(recipe_id)
                .or(wks_mission_recipe::Column::Recipe1Id.eq(recipe_id))
                .or(wks_mission_recipe::Column::Recipe2Id.eq(recipe_id))
                .or(wks_mission_recipe::Column::Recipe3Id.eq(recipe_id))
                .or(wks_mission_recipe::Column::Recipe4Id.eq(recipe_id)),
        )
        .select_only()
        .column_as(wks_mission_to_do::Column::TemporaryAction, "action")
        .column_as(wks_mission_to_do::Column::TemporaryActionCount, "count");
    let result = query
        .into_model::<TemporaryActionInfo>()
        .one(conn)
        .await
        .map_err(|_| StatusError::internal_server_error())?
        .ok_or_else(|| StatusError::not_found())?;
    res.render(Json(result));
    Ok(())
}
