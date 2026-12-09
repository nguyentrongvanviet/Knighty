#include<Book/AIEnemy.hpp>
#include<Book/Enemy.hpp>
#include<Boss/Zulan.hpp>

AIZulan::AIZulan()
{
	
}

int AIZulan::getNumTimesToShoot(std::string weaponName) const
{
	
	if(NumShootPerSkill.find(weaponName) != NumShootPerSkill.end())
	{
		return NumShootPerSkill.at(weaponName);
	} else return 5;
}

void AIZulan::update(Enemy* mob, Entity* target, sf::Time dt)
{
	ElapseTime += dt.asSeconds();
	
	if(auto zulan = dynamic_cast<Zulan*>(mob))
	{
		if(zulan->isFury())
		{
			NextShootTime = 0.5f;
			spamShootTime = 0.1f;
			
			NumShootPerSkill["Zulan Laser"] = 1;
			NumShootPerSkill["Zulan Radial Shot"] = 20;
			NumShootPerSkill["Zulan Shot"] = 0;
			NumShootPerSkill["Zulan Bomb"] = 3;
			NumShootPerSkill["Blind shot"] = 10;
		} else {
			NextShootTime = 1.0f;
			spamShootTime = 0.1f;
			NumShootPerSkill["Zulan Laser"] = 0;
			NumShootPerSkill["Zulan Radial Shot"] = 20;
			NumShootPerSkill["Zulan Shot"] = 30;
			NumShootPerSkill["Zulan Bomb"] = 0;
			NumShootPerSkill["Blind shot"] = 0;
		}
	}
	if (mob->inRange(target))
	{
		mob->chase(target, dt);
		if(isShooting)
		{
			if(getNumTimesToShoot(CurrentWeapon) == 0)
			{
				isShooting = false;
				ElapseTime = 0.0f;
				return;
			}
			if(ElapseTime)
			{
				if(ElapseTime >= spamShootTime)
				{
					mob->shoot(target, dt);
					ElapseTime = 0.0f;
					ShootTime++;
					if(ShootTime >= getNumTimesToShoot(CurrentWeapon))
					{
						isShooting = false;
						ElapseTime = 0.0f;
					}
				}
			}
		} else {
			if (ElapseTime >= NextShootTime)
			{
				isShooting = true;
				ElapseTime = 0.0f;
				ShootTime = 0;
				NumShootPerSkill.clear();
				mob->SwitchWeapon();
				CurrentWeapon = mob->getCurrentWeaponName();
			}
		}
	}
	else
	{
		mob->wander(dt);
	}
}