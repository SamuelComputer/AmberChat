from django.db import models
from django.contrib.auth.models import AbstractUser

class User(AbstractUser):
    # Presence tracking for the glowing amber ring feature
    is_online = models.BooleanField(default=False)
    avatar = models.ImageField(upload_to='avatars/', null=True, blank=True)
    bio = models.TextField(max_length=500, blank=True)
    
    def __str__(self):
        return self.username
