#version 460 core

out vec4 FragColor;

in vec4 vertexColor;
in vec2 vertexUV;

uniform sampler2D modelTexture;
uniform bool isTextured;

void main()
{
	if(isTextured)
	{
		FragColor = texture(modelTexture, vertexUV);
	}
	else
	{
		FragColor = vertexColor;
	}
}