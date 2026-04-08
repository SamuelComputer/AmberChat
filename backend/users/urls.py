from django.urls import path
from .views import UserJoinView, ProfileUpdateView

urlpatterns = [
    path('join/', UserJoinView.as_view(), name='user-join'),
    path('profile/update/<str:username>/', ProfileUpdateView.as_view(), name='profile-update'),
]
