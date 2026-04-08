from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.parsers import MultiPartParser, FormParser
from .models import User
from .serializers import UserSerializer

class UserJoinView(APIView):
    """
    Checks if a user exists by username. If not, creates them.
    Allows optional avatar upload during join.
    """
    parser_classes = (MultiPartParser, FormParser)

    def post(self, request, *args, **kwargs):
        username = request.data.get('username')
        if not username:
            return Response({"error": "Username is required"}, status=status.HTTP_400_BAD_REQUEST)
        
        user, created = User.objects.get_or_create(username=username)
        
        # If an avatar is provided in the join request, update it
        avatar = request.FILES.get('avatar')
        if avatar:
            user.avatar = avatar
            user.save()
            
        serializer = UserSerializer(user)
        return Response(serializer.data, status=status.HTTP_200_OK)

class ProfileUpdateView(APIView):
    """
    Update profile details (username, bio, avatar).
    """
    parser_classes = (MultiPartParser, FormParser)

    def post(self, request, username, *args, **kwargs):
        try:
            user = User.objects.get(username=username)
        except User.DoesNotExist:
            return Response({"error": "User not found"}, status=status.HTTP_404_NOT_FOUND)
            
        new_username = request.data.get('username')
        new_bio = request.data.get('bio')
        avatar = request.FILES.get('avatar')
        
        if new_username and new_username != user.username:
            if User.objects.filter(username=new_username).exists():
                return Response({"error": "Username already taken"}, status=status.HTTP_400_BAD_REQUEST)
            user.username = new_username
            
        if new_bio is not None:
            user.bio = new_bio
            
        if avatar:
            user.avatar = avatar
            
        user.save()
        serializer = UserSerializer(user)
        return Response(serializer.data, status=status.HTTP_200_OK)
