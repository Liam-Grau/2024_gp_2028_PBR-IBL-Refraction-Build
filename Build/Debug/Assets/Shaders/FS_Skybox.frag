#version 460 core

out vec4 FragColor;

in vec3 vertexUV;

uniform samplerCube skybox;

void main()
{
	FragColor = textureLod(skybox, vertexUV, 2.0);
}