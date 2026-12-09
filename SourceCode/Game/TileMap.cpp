#include "Book/TileMap.hpp"
#include<Control/Foreach.hpp>
#include <fstream> 
#include<Book/Character.hpp>
#include<Book/Enemy.hpp>
#include<Object/Decorator.hpp>
#include<Object/Chest/Chest.hpp>
#include<Object/Chest/Cage.hpp>
#include<Object/Floor/SpikeFloor.hpp>
#include<Object/Chest/ExplosiveBarrel.hpp>
#include<Object/Chest/Barrel.hpp>
#include <Control/WeaponLoader.hpp>
#include <Control/WeaponBuilder.hpp>

#include<Object/Mob/Boar.hpp> 
#include<Object/Mob/GoblinShooter.hpp>
#include<Object/Mob/GoblinMageRoyal.hpp>
#include<Object/Mob/GoblinMageSorcerer.hpp>
#include<Object/Mob/GoblinSupport.hpp>
#include<Object/Mob/GoblinWarrior.hpp>
#include<Object/Mob/GoblinExecutor.hpp>
#include<Object/Mob/MadScientist.hpp>
#include<Object/Mob/SwordMinion.hpp>
#include<Object/Mob/BlunderbussPistolMinion.hpp>
#include<Object/Mob/RifleMinion.hpp>
#include<Object/Ally/KnightServant.hpp>
#include<Boss/GoblinPriest.hpp>
#include<Boss/Zulan.hpp> 

TileMap::TileMap()
{

}
TileMap::~TileMap() 
{    
    layers.clear(); 
    entities.clear(); 
    // Destructor
}

bool TileMap::loadFromFile(const std::string& jsonFile) 
{
    File = jsonFile ; 
    std::ifstream file(jsonFile) ;  
    if(!file.is_open())return false ;
    json datafile ; 
    file >> datafile  ; 
    for(auto &data: datafile["maps"] )
    {
        std::string path =  data["fileName"] ; 
        int x = data["x"] ; 
        int y = data["y"] ; 
        std::filesystem::path jsonPath(jsonFile);
        std::filesystem::path jsonDir = jsonPath.parent_path();
        std::filesystem::path resolvedPath = jsonDir / path;
        if(!load(resolvedPath.string(),x,y,data["height"],data["width"]))return false;
    }
    return true ; 
}
bool TileMap::load(const std::string& jsonFile,int x , int y,int height, int width ) 
{

    File = jsonFile ; 
    // Load JSON file
    std::ifstream file(jsonFile);
    if (!file.is_open())return false;  
    
    json mapData;
    file >> mapData;
    // Load tilesets.back()f
    tilesets.push_back(std::vector<Tileset>());
    for (auto& tilesetData : mapData["tilesets"]) 
    {
        if (tilesetData.contains("image") == true)
        {
            Tileset tileset;
            std::string imagePath = tilesetData["image"];
            // Resolve imagePath relative to the JSON file's directory
            std::filesystem::path jsonPath(jsonFile);
            std::filesystem::path jsonDir = jsonPath.parent_path();
            std::filesystem::path resolvedImagePath = jsonDir / imagePath;

            // Load the tileset texture from the resolved path
            if (!tileset.texture.loadFromFile(resolvedImagePath.string())) {
                return false;
            }
            tileset.File = resolvedImagePath.string();
            tileset.firstGid = tilesetData["firstgid"];
            tileset.tileWidth = tilesetData["tilewidth"];
            tileset.tileHeight = tilesetData["tileheight"]; 
            tileset.columns = tilesetData["columns"];
            tileset.tileCount = tilesetData["tilecount"];
            tilesets.back().push_back(tileset);
        }
        else
        {
            for (auto& tiles : tilesetData["tiles"])
            {
                if (!tiles.contains("objectgroup"))
                {
                    abort(); 
                }
                Tileset tileset;
                std::string imagePath = tiles["image"];
                // Resolve imagePath relative to the JSON file's directory
                std::filesystem::path jsonPath(jsonFile);
                std::filesystem::path jsonDir = jsonPath.parent_path();
                std::filesystem::path resolvedImagePath = jsonDir / imagePath;

                // Load the tileset texture from the resolved path
                if (!tileset.texture.loadFromFile(resolvedImagePath.string())) {
                    return false;
                }
                tileset.File = resolvedImagePath.string();
                tileset.firstGid = int(tilesetData["firstgid"]) + int(tiles["id"]) ; 
                tileset.tileWidth = tiles["imagewidth"];
				tileset.type = tiles["type"];
                tileset.tileHeight = tiles["imageheight"];
                tileset.tileCount = 1; 
                auto& temp = tiles["objectgroup"];
                for(auto &info : temp["objects"]) // changed x to temp
                {
                    tileset.hitbox = Hitbox(sf::FloatRect(info["x"], info["y"] , info["width"], info["height"])); // changed x to info
                }
                tilesets.back().push_back(tileset);
            }
        }
    }
    
    // Load layers
    for (auto& layerData : mapData["layers"])
    {
        if (layerData["type"] == "imagelayer")
        {
            std::string imagePath = layerData["image"];
            std::filesystem::path jsonPath(jsonFile);
            std::filesystem::path jsonDir = jsonPath.parent_path();
            std::filesystem::path resolvedImagePath = jsonDir / imagePath;
            // Resolve imagePath relative to the JSON file's directory

            // Load the background texture
            sf::Texture backgroundTexture;
            if (!backgroundTexture.loadFromFile(resolvedImagePath.string())) {
                return false;
            }
            // backgroundTexture.loadFromFile("Media/Assets/Maps/Title/background.png");
            layers.push_back(new ImageLayer());
            auto layer = static_cast<ImageLayer*>(layers.back());
            layer->type = Layer::ImageLayer;
            layer->name = layerData["name"];
            layer->visible = layerData["visible"];
            layer->texture.loadFromFile(resolvedImagePath.string());
            layer->sprite.setTexture(layer->texture);
            layer->sprite.setPosition(layerData["x"].get<float>() + x, layerData["y"].get<float>() + y);
        }
        else if (layerData["type"] == "tilelayer")
        {
            layers.push_back(new TileLayer());
            auto layer = static_cast<TileLayer*>(layers.back());
            layer->type = Layer::TileLayer;
            layer->name = layerData["name"];
            layer->visible = layerData["visible"];
            layer->width = layerData["width"];
            layer->height = layerData["height"];
            layer->setPosition(layerData["x"].get<float>() + x, layerData["y"].get<float>() + y);
            // Load tile data
            layer->vertices.resize(tilesets.back().size());
            for (size_t i = 0; i < tilesets.back().size(); ++i) {
                layer->vertices[i].setPrimitiveType(sf::Quads);
                layer->vertices[i].resize(layerData["data"].size() * 4);
            }
            layer->tilesets = tilesets.back();
            for (int i = 0; i < layerData["data"].size(); i++)
            {
                int tileId = layerData["data"][i];
                if (tileId == 0) continue; // Skip empty tiles
                int  tilesetIndex = 0;
                for (int j = 0; j < tilesets.back().size(); j++)
                {
                    if (tileId >= tilesets.back()[j].firstGid && tileId < tilesets.back()[j].firstGid + tilesets.back()[j].tileCount)
                    {
                        tilesetIndex = j;
                        break;
                    }
                }
                int localTileId = tileId - tilesets.back()[tilesetIndex].firstGid;
                float tileX = (localTileId % tilesets.back()[tilesetIndex].columns) * tilesets.back()[tilesetIndex].tileWidth * 1.0f;
                float tileY = (localTileId / tilesets.back()[tilesetIndex].columns) * tilesets.back()[tilesetIndex].tileHeight * 1.0f;

                // Calculate the position of the tile in the layer
                float X = (i % layer->width) * tilesets.back()[tilesetIndex].tileWidth * 1.0f;
                float Y = (i / layer->width) * tilesets.back()[tilesetIndex].tileHeight * 1.0f;

                // Define the vertices for the tile
                sf::Vertex* quad = &layer->vertices[tilesetIndex][i * 4];
                quad[0].position = sf::Vector2f(X + x, Y + y);
                quad[1].position = sf::Vector2f(X + x + tilesets.back()[tilesetIndex].tileWidth, Y + y);
                quad[2].position = sf::Vector2f(X + x + tilesets.back()[tilesetIndex].tileWidth, Y + y + tilesets.back()[tilesetIndex].tileHeight);
                quad[3].position = sf::Vector2f(X + x, Y + y + tilesets.back()[tilesetIndex].tileHeight);

                // Set the texture coordinates
                quad[0].texCoords = sf::Vector2f(tileX, tileY);
                quad[1].texCoords = sf::Vector2f(tileX + tilesets.back()[tilesetIndex].tileWidth, tileY);
                quad[2].texCoords = sf::Vector2f(tileX + tilesets.back()[tilesetIndex].tileWidth, tileY + tilesets.back()[tilesetIndex].tileHeight);
                quad[3].texCoords = sf::Vector2f(tileX, tileY + tilesets.back()[tilesetIndex].tileHeight);
            }
        }
        else if (layerData["type"] == "objectgroup")
        {
            layers.push_back(new ObjectLayer());
            auto layer = static_cast<ObjectLayer*>(layers.back());
            layer->type = Layer::ObjectGroup;
            layer->name = layerData["name"];
            layer->visible = layerData["visible"];
            layer->setPosition(layerData["x"].get<float>() + x, layerData["y"].get<float>() + y);
            // Load object
            for (auto& objectData : layerData["objects"])
            {
                const sf::Vector2f position(objectData["x"].get<float>() + x,
                                            objectData["y"].get<float>() + y);
                if (objectData["type"] == "Collider")
                {
                    layer->entities.push_back(new Entity(
                        "Collider",
                        position,
                        sf::FloatRect(position.x, position.y,
                            objectData["width"],
                            objectData["height"])
                    ));
                }
                else if (objectData["type"] == "Point")
                {
                    if (objectData["name"] == "StartingPoint")
                    {
                        startingPoint = position;
                    }
                    else if (objectData["name"] == "Zulan")
                    {
                        spawnPoints.push_back(std::make_pair("Zulan", position));
                    }
                    else if (objectData["name"] == "GoblinShooter")
                    {
                        spawnPoints.push_back(std::make_pair("GoblinShooter", position));
                    }
                    else if (objectData["name"] == "GoblinWarrior")
                    {
                        spawnPoints.push_back(std::make_pair("GoblinWarrior", position));
                    }
                    else if (objectData["name"] == "GoblinSupport")
                    {
                        spawnPoints.push_back(std::make_pair("GoblinSupport", position));
                    }
                    else if (objectData["name"] == "GoblinExecutor")
                    {
                        spawnPoints.push_back(std::make_pair("GoblinExecutor", position));
                    }
                    else if (objectData["name"] == "GoblinMageRoyal")
                    {
                        spawnPoints.push_back(std::make_pair("GoblinMageRoyal", position));
                    }
                    else if (objectData["name"] == "GoblinMageSorcerer")
                    {
                        spawnPoints.push_back(std::make_pair("GoblinMageSorcerer", position));
                    }
                    else if (objectData["name"] == "MadScientist")
                    {
                        spawnPoints.push_back(std::make_pair("MadScientist", position));
                    }
                    else if (objectData["name"] == "Boar")
                    {
                        spawnPoints.push_back(std::make_pair("Boar", position));
                    }
                    else if (objectData["name"] == "SwordMinion")
                    {
                        spawnPoints.push_back(std::make_pair("SwordMinion", position));
                    }
                    else if (objectData["name"] == "RifleMinion")
                    {
						spawnPoints.push_back(std::make_pair("RifleMinion", position));
                    }
                    else if (objectData["name"] == "BlunderbussPistolMinion")
                    {
						spawnPoints.push_back(std::make_pair("BlunderbussPistolMinion", position));
                    }
                    else if(objectData["name"] == "GoblinPriest")
                    {
                        spawnPoints.push_back(std::make_pair("GoblinPriest", position));
					}
                }
                else 
                {
                    int gid = objectData["gid"];
                    size_t tilesetIndex = 0; 

                    for (size_t j = 0; j < tilesets.back().size(); ++j)
                    {
                        if (gid == tilesets.back()[j].firstGid)
                        {
                            tilesetIndex = j;
                            break;
                        }
                    }
                    const auto& tile = tilesets.back()[tilesetIndex];
                    const float objectHeight = objectData["height"].get<float>();
                    const float scaleX = objectData["width"].get<float>() / tile.tileWidth;
                    const float scaleY = objectHeight / tile.tileHeight;
                    const sf::Vector2f spritePosition(position.x, position.y - objectHeight);
                    const auto& tileHitbox = tile.hitbox.hitbox;
                    const sf::FloatRect hitbox(
                        spritePosition.x + tileHitbox.left * scaleX,
                        spritePosition.y + tileHitbox.top * scaleY,
                        tileHitbox.width * scaleX,
                        tileHitbox.height * scaleY);

                    if (objectData["name"] == "Chest")
                    {
                        layer->entities.push_back(new Chest(spritePosition, hitbox, scaleX, scaleY));
                    }
                    else if (objectData["name"] == "ExplosiveBarrel")
                    {
                        layer->entities.push_back(new ExplosiveBarrel(spritePosition, hitbox, scaleX, scaleY));
                    }
                    else if (objectData["name"] == "Barrel")
                    {
                        layer->entities.push_back(new Barrel(spritePosition, hitbox, scaleX, scaleY));
                    }
                    else if (objectData["name"] == "Cage")
                    {
                        layer->entities.push_back(new Cage(spritePosition, hitbox, scaleX, scaleY));
                    }
                    else if (objectData["name"] == "SpikeFloor")
                    {
                        layer->entities.push_back(new SpikeFloor(spritePosition, hitbox, scaleX, scaleY));
                    }
                    else
                    {
                        layer->entities.push_back(
                            new Decorator(objectData["name"], tile.File, spritePosition, hitbox, scaleX, scaleY));
                    }
                }
            }
            for (auto&x : layer->entities)
            {
                entities.emplace_back(x); 
            }
        }
        layers.back()->area = Hitbox(sf::FloatRect (x, y, width, height));
    }
    sort(layers.begin(), layers.end(), [](const Layer* x, const Layer* y) {return x->area < y->area; });
    return true;
}
void TileMap::initEntities(State* state)
{
    for (auto [s, position] : spawnPoints)
    {
        if (s == "Zulan")
        {
            entities.push_back(new Zulan(position, state));
        }
        else if (s == "GoblinShooter")
        {
            entities.push_back(new GoblinShooter(position, state));
        }
        else if(s=="GoblinWarrior")
        {
            entities.push_back(new GoblinWarrior(position, state));
        }
        else if(s=="GoblinSupport")
        {
            entities.push_back(new GoblinSupport(position, state));
        }
        else if(s=="GoblinExecutor")
        {
            entities.push_back(new GoblinExecutor(position, state));
        }
        else if(s=="GoblinMageRoyal")
        {
            entities.push_back(new GoblinMageRoyal(position, state));
        }
        else if(s=="GoblinMageSorcerer")
        {
            entities.push_back(new GoblinMageSorcerer(position, state));
        }
        else if(s=="MadScientist")
        {
            entities.push_back(new MadScientist(position, state));
        }
        else if(s=="Boar")
        {
            entities.push_back(new Boar(position, state));
        }
        else if(s=="SwordMinion")
        {
            entities.push_back(new SwordMinion(position, state));
        }
        else if (s == "RifleMinion")
        {
            entities.push_back(new RifleMinion(position, state));
        }
        else if (s == "BlunderbussPistolMinion")
        {
            entities.push_back(new BlunderbussPistolMinion(position, state));
		}
        else if (s == "GoblinPriest")
        {
            entities.push_back(new GoblinPriest(position, state));
        }   
    } 
}
void TileMap::draw(sf::RenderTarget& target, sf::RenderStates states)const
{
    Character* player = getPlayer(); 
    std::vector<Entity*> updateEntities;
    for (auto& entity : entities)
    {
        if (player)
        {
            float distance = sqrt(pow(entity->getPosition().x - player->getPosition().x, 2) + pow(entity->getPosition().y - player->getPosition().y, 2));
            if (distance < player->updateRange)
            {
                updateEntities.push_back(entity);
            }
        }
    }
    for(auto& x : layers)
    {
        x->draw(target, states); // Draw each layer
	}
    for (auto& x : updateEntities)
    {
		x->draw(target, states); // Draw each entity
    }
    camera.draw(target, states); // Draw the camera
}
bool TileMap::handleEvent(const sf::Event& event,sf::RenderWindow* window) 
{
    camera.handleEvents(event);
    for(auto&x : entities)
    {
        if (auto character = dynamic_cast<Character*>(x))
        {
            if(character->isDeath()) continue; // Skip handling events for dead characters
            character->handleEvent(event, window);
        }
    }
    return 0; 
}
bool TileMap::update(sf::Time dt)
{
    camera.update(dt); 
    //Character* player = nullptr; 

    /*for (auto& x : entities)
    {
        if (auto character = dynamic_cast<Character*>(x))
        {
            player = character;
        }
    }*/
    Character* player = getPlayer(); 
    if (player == nullptr || player->isDeath())
    {
        return 0;
    }
    for (auto x : player->ally)
    {
        if (x == "KnightServant")
        {
			entities.push_back(new KnightServant(player->getPosition() , state,player));
        }
    }
    player->ally.clear();
    std::vector<Entity*> updateEntities;
    for (auto& entity : entities)
    {
        if (player)
        {
            float distance = sqrt(pow(entity->getPosition().x - player->getPosition().x, 2) + pow(entity->getPosition().y - player->getPosition().y, 2));
            if (dynamic_cast<Ally*>(entity)||distance < player->updateRange)
            {
                updateEntities.push_back(entity);
            } else if (entity->type == Entity::Type::AllyProjectile || entity->type == Entity::Type::EnemyProjectile)
            {
                PopQueueEntities.push_back(entity); // Remove projectiles that are out of range
            } 
        }
        if(auto projectile = dynamic_cast<Projectile2*>(entity))
        {
            projectile->setCameraManager(&camera);
        }
    }
    
    if(player && player->isDeath()) player = nullptr;
    bool ok = 1; 
    for (auto& x : updateEntities)
    {
        if (auto enemy = dynamic_cast<Enemy*>(x))
        {
            enemy->update(player, dt); 
            if (ok&&!enemy->isDeath())
            {
                ok = 0;
                for (auto x : updateEntities)
                {
                    if (auto t = dynamic_cast<Ally*>(x))
                    {
                        t->update(enemy, dt);
                    }
                }
            }
        }
    }
    if (ok)
    {
        for (auto x : updateEntities)
        {
            if (auto t = dynamic_cast<Ally*>(x))
            {
                t->update(nullptr, dt);
            }
        }
    }
    
    for (auto& x : updateEntities)x->update(dt);
    for (auto& x : updateEntities)
    {
        if (auto object = dynamic_cast<Object*>(x))
        {
            object->update(player); 
        }
    }

    handleCollision();
    
    auto drawingOrder = [](const Entity* a, const Entity* b)
    {
        return (a->getHitbox().hitbox.top + a->getHitbox().hitbox .height < b->getHitbox().hitbox.top + b->getHitbox().hitbox.height) ||
        (a->getHitbox().hitbox.top + a->getHitbox().hitbox.height == b->getHitbox().hitbox.top + b->getHitbox().hitbox.height &&
        a->getHitbox().hitbox.left + a->getHitbox().hitbox.width < b->getHitbox().hitbox.left + b->getHitbox().hitbox.width);
    };
    updateQueueEntities();
    sort(entities.begin(),entities.end(),drawingOrder);
    
    return 0; 
}

void TileMap::updateQueueEntities()
{
    // Process entities in the push queue
    for (auto& entity : PushQueueEntities)
    {
        if (entity)
        {
            entities.push_back(entity);
        }
    }
    PushQueueEntities.clear();

    // Process entities in the pop queue
    for (auto& entity : PopQueueEntities)
    {
        auto it = std::find(entities.begin(), entities.end(), entity);
        if (it != entities.end())
        {
            entities.erase(it);
        }
    }
 
    for (auto& entity : PopQueueEntities)
    {
        if (entity)
        {
            delete entity; // Clean up the entity if it was dynamically allocated
        }
    }


    PopQueueEntities.clear();

    for (auto& entity : PopQueueEntitiesNoDelete)
    {
        auto it = std::find(entities.begin(), entities.end(), entity);
        if (it != entities.end())
        {
            entities.erase(it);
        }
    }
    PopQueueEntitiesNoDelete.clear();
}
 
void TileMap::handleCollision()
{
    //// entities intersect with entities 
    std::vector<Entity*> updateEntities;
	std::vector<std::pair<Entity*, Entity*>> collision; // To avoid checking the same pair twice
    Character* player = getPlayer();
    for(auto& entity : entities){
        if(player){
            float updateRange = player->updateRange * 1.5f;
            float distance = sqrt(pow(entity->getPosition().x - player->getPosition().x, 2) + pow(entity->getPosition().y - player->getPosition().y, 2));
            if(distance < updateRange){
                updateEntities.push_back(entity);
            }
        } else updateEntities.push_back(entity);
    }
    for (auto& entity : updateEntities)if (entity->movable())
    {
        for (auto& other : updateEntities)if (!other->movable())
        {
            if (isBodyCollide(entity, other))
            {
                other->bodyCollide(entity);
                entity->bodyCollide(other);
            }
        }
    }
    for (int i = 0; i < updateEntities.size(); i++)if (updateEntities[i]->movable())
    {
        for (int j = i + 1; j < updateEntities.size(); j++)if (updateEntities[j]->movable())
        {
            if (isBodyCollide(updateEntities[i], updateEntities[j]))
            {
                updateEntities[i]->bodyCollide(updateEntities[j]);
                updateEntities[j]->bodyCollide(updateEntities[i]);
            }
        }
    }


    for (auto& entity : updateEntities)if (entity->movable())
    {
        for (auto& other : updateEntities)if (!other->movable())
        {
            if (isBodyCollide(entity, other))
            {
                other->bodyCollide(entity);
                entity->bodyCollide(other);
            }
        }
    }

    for(auto& entity : updateEntities)if(entity->movable())
    {
        for (auto& other : updateEntities)if(!other->movable())
        {
            if (isCollide(entity, other))
            {
                other->collide(entity); 
                entity->collide(other); 
            }
        }
	}
	for (int i = 0; i < updateEntities.size(); i++)if (updateEntities[i]->movable())
    {
		for (int j = i + 1; j < updateEntities.size(); j++)if (updateEntities[j]->movable())
        {
            if(isCollide(updateEntities[i],updateEntities[j])) 
            {
				updateEntities[i]->collide(updateEntities[j]);
                updateEntities[j]->collide(updateEntities[i]);
            }
		}
    }


    for (auto& entity : updateEntities)if (entity->movable())
    {
        for (auto& other : updateEntities)if (!other->movable())
        {
            if (isCollide(entity, other))
            {
                other->collide(entity);
                entity->collide(other);
            }
        }
    }

    // Handle potential aftermath of collisions here
}
Character* TileMap::getPlayer()const
{
    for (auto x : entities)
    {
        if(auto character = dynamic_cast<Character*>(x))
        {
            return character; 
		}   
    }
    return nullptr; 
    //throw std::runtime_error("No player found in the TileMap entities."); 
}
Entity* TileMap::getZulan()const
{
    for (auto x : entities)
    {
        if (auto zulan= dynamic_cast<Zulan*>(x))
        {
            return zulan;
        }
    }
    return nullptr;
}
void TileMap::setState(State* state)
{
    this->state = state;
}