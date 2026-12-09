#pragma once
#include<Control/ResourceManager.hpp>
#include<Book/Utility.hpp>
#include<Book/Character.hpp>
#include<Book/Strategy/WeaponBehavior.hpp>
#include<Book/Strategy/WeaponAnimation.hpp>
#include<Control/CameraManager.hpp>
#include <Book/Strategy/StatusEffect/CameraEffect.hpp>
#include<Control/WeaponLoader.hpp>


class Knight : public Character
{
public:
    Knight(sf::Vector2f position,State* state, CameraManager* cameraManager = nullptr): Character("Knight", position, state, cameraManager)
    {
        this->attributes.setMaxHealth(2000000); 
		this->attributes.setHealth(2000000);
        WeaponLoader weaponLoader(state);
        type = Entity::Type::Ally; 
        movingAnimation = std::make_unique<Character_MovingAnimation>(
            &ResourceManager::getInstance().get<sf::Texture>(Textures::ID::Knight),
            sf::Vector2u(8, 3), 
            0.1f,  // Switch time for the animation
            this->position, 
            2.1f, // Scale of the animation,
            this,
            sf::Vector2f(0.5f, 1), // Middle position for the animation
            &attributes // Pass the attributes to the moving animation
        );  
        statusEffect.push_back(std::make_shared<FollowCameraEffect>(cameraManager, this)); // Add follow camera effect
        
        auto loadOptionalWeapon = [&](const char* weaponName)
        {
            try {
                inventory->addWeapon(weaponLoader.LoadWeapons(weaponName), this);
            } catch (const std::exception&) {
                // The Knight can still start with the required sword.
            }
        };

        loadOptionalWeapon("AK47");
        inventory->addWeapon(weaponLoader.LoadWeapons("Sword"), this);
        for (const char* weaponName : {"ThrowBomb", "Laser Gun", "Staff"}) {
            loadOptionalWeapon(weaponName);
        }

        movingAnimation->speed = 600.0f;
    }
    ~Knight() override = default; // Default destructor
    Hitbox getHitbox() const 
    {
        sf::Vector2f position = this->getPosition()-sf::Vector2f(22.0f,12.0f);
        Hitbox tempHitbox;
        tempHitbox.hitbox = sf::FloatRect(position.x, position.y, 50, 12);
        return tempHitbox; // Return the hitbox of the knight
    }
    Hitbox getBodyHitbox() const override
    {
        sf::Vector2f position = this->getPosition()-sf::Vector2f(22.0f,60.0f);
        Hitbox tempHitbox;
        tempHitbox.hitbox = sf::FloatRect(position.x, position.y, 50, 60);
		return tempHitbox; // Return the body hitbox of the knight
    }
    void collide(Entity* other) override final 
    {
        movingAnimation->handleCollision(other); 
	}
    virtual void draw(sf::RenderTarget& target, sf::RenderStates states) const override
    {
        movingAnimation->draw(target, states);
        
		getBodyHitbox().draw(target, states, sf::Color(50, 200, 50, 128)); // Draw the body hitbox of the knight
		
        getHitbox().draw(target, states, sf::Color(200, 50, 50, 128)); // Draw the hitbox of the knight

        inventory->draw(target, states); // Draw the inventory
        sf::CircleShape circle(3);
        circle.setPosition(getHandPosition());
        circle.setFillColor(sf::Color::Green); // Set the color of the circle to red
        // Draw the circle at the hand position for debugging purposes
        target.draw(circle, states);
    }
    void bodyCollide(Entity* other)override final
    {
        // here is right ; 
    }
};
